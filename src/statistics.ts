import { editorMetrics, readTime } from './parity.ts';
import { graphemeCount, graphemeStarts, lineStarts, type Settings, type StatusField } from './writing.ts';

type StatisticsSettings = Pick<Settings, 'status' | 'reading' | 'tamilSpeed' | 'englishSpeed'>;
export type StatisticsLabels = Partial<Record<StatusField | 'Reading', string>>;
type Request = { start: number; end: number; caret: number; settings: StatisticsSettings };
type WorkerRequest = Request & { text?: string };
type Metrics = ReturnType<typeof editorMetrics>;
type Counts = { wordTotal?: number; reading?: Metrics; sentences?: number; characters?: number };
const MAX_INDEXED_LINE_LENGTH = 100_000;

function updateCounts(counts: Counts, text: string, status: Settings['status'], reading: boolean) {
  const words = (status.Words && counts.wordTotal === undefined) || (reading && counts.reading === undefined);
  const sentences = status.Sentences && counts.sentences === undefined;
  if (words || sentences) {
    const metrics = editorMetrics(text, { words, sentences, classify: reading });
    if (words) {
      counts.wordTotal = metrics.total;
      if (reading) counts.reading = metrics;
    }
    if (sentences) counts.sentences = metrics.sentences;
  }
  if (status.Characters) counts.characters ??= graphemeCount(text);
}

function offsetIndex(starts: number[], offset: number) {
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (starts[middle] <= offset) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

function countLabel(total: number, selection: number | undefined, unit: string) {
  const count = selection === undefined ? String(total) : `${selection} of ${total}`;
  return `${count} ${unit}${total === 1 ? '' : 's'}`;
}

class StatisticsCache {
  private text = '';
  private total: Counts = {};
  private selection?: { start: number; end: number; text: string; counts: Counts };
  private lines?: number[];
  private column?: { line: number; starts?: number[]; last?: { caret: number; number: number } };

  labels({ text, start, end, caret, settings }: WorkerRequest): StatisticsLabels {
    if (text !== undefined && text !== this.text) {
      this.text = text;
      this.total = {};
      this.selection = undefined;
      this.lines = undefined;
      this.column = undefined;
    }

    const { status, reading } = settings;
    const hasSelection = start !== end;
    const selectedAll = hasSelection && start === 0 && end === this.text.length;
    const labels: StatisticsLabels = {};
    updateCounts(this.total, this.text, status, reading && (!hasSelection || selectedAll));
    let selected: Counts | undefined;
    if (selectedAll) {
      selected = this.total;
    } else if (hasSelection && (status.Words || status.Sentences || status.Characters || reading)) {
      if (this.selection?.start !== start || this.selection.end !== end) {
        this.selection = { start, end, text: this.text.slice(start, end), counts: {} };
      }
      updateCounts(this.selection.counts, this.selection.text, status, reading);
      selected = this.selection.counts;
    }

    if (status.Words) labels.Words = countLabel(this.total.wordTotal!, selected?.wordTotal, 'word');
    if (status.Sentences) labels.Sentences = countLabel(this.total.sentences!, selected?.sentences, 'sentence');
    if (status.Characters) labels.Characters = countLabel(this.total.characters!, selected?.characters, 'character');
    if (reading) labels.Reading = readTime(selected?.reading ?? this.total.reading!, settings) + (hasSelection ? ' (selection)' : '');

    if (status.Line || status.Column) {
      const lines = this.lines ??= lineStarts(this.text);
      const line = offsetIndex(lines, caret);
      if (status.Line) labels.Line = `Ln ${line + 1}`;
      if (status.Column) {
        const start = lines[line];
        if (this.column?.line !== line) {
          const end = line + 1 < lines.length ? lines[line + 1] - 1 : this.text.length;
          this.column = { line };
          if (end - start <= MAX_INDEXED_LINE_LENGTH) this.column.starts = graphemeStarts(this.text.slice(start, end));
        }
        const column = this.column;
        if (column.last?.caret !== caret) {
          let count = 0;
          let boundary = start;
          if (column.starts) {
            count = offsetIndex(column.starts, caret - start);
            boundary += column.starts[count];
          }
          // A selection offset can fall inside a grapheme, including inside a surrogate pair.
          if (boundary !== caret) count += graphemeCount(this.text.slice(boundary, caret));
          column.last = { caret, number: count + 1 };
        }
        labels.Column = `Col ${column.last.number}`;
      }
    }
    return labels;
  }
}

type Job = {
  text: string;
  request: Request;
  resolve: (labels: StatisticsLabels | undefined) => void;
};

const WORKER_THRESHOLD = 50_000;

export class EditorStatistics {
  private cache = new StatisticsCache();
  private makeWorker?: () => Worker;
  private worker?: Worker;
  private workerText?: string;
  private active?: Job;
  private waiting?: Job;

  constructor(makeWorker?: () => Worker) {
    this.makeWorker = makeWorker;
  }

  async labels(text: string, start: number, end: number, direction: HTMLTextAreaElement['selectionDirection'], settings: StatisticsSettings): Promise<StatisticsLabels | undefined> {
    const { status, reading, tamilSpeed, englishSpeed } = settings;
    if (!reading && !Object.values(status).some(Boolean)) return {};
    const request = { start, end, caret: direction === 'backward' ? start : end, settings: { status, reading, tamilSpeed, englishSpeed } };
    if (!this.worker && this.makeWorker && text.length >= WORKER_THRESHOLD) this.startWorker();
    if (!this.worker) return this.cache.labels({ text, ...request });

    return new Promise<StatisticsLabels | undefined>(resolve => {
      const job = { text, request, resolve };
      if (this.active) {
        this.waiting?.resolve(undefined);
        this.waiting = job;
      } else {
        this.send(job);
      }
    });
  }

  private startWorker() {
    try {
      this.worker = this.makeWorker!();
      this.worker.onmessage = ({ data }: MessageEvent<StatisticsLabels>) => {
        this.active?.resolve(data);
        this.active = undefined;
        if (this.waiting) {
          const job = this.waiting;
          this.waiting = undefined;
          this.send(job);
        }
      };
      this.worker.onerror = event => { event.preventDefault(); this.fallback(); };
      this.worker.onmessageerror = () => this.fallback();
      this.cache = new StatisticsCache();
    } catch {
      this.fallback();
    }
  }

  private send(job: Job) {
    this.active = job;
    const text = this.workerText === job.text ? undefined : job.text;
    this.workerText = job.text;
    try {
      this.worker!.postMessage({ text, ...job.request } satisfies WorkerRequest);
    } catch {
      this.fallback();
    }
  }

  private fallback() {
    this.worker?.terminate();
    this.worker = undefined;
    this.workerText = undefined;
    this.makeWorker = undefined;
    const latest = this.waiting ?? this.active;
    if (this.waiting) this.active?.resolve(undefined);
    this.active = this.waiting = undefined;
    if (latest) latest.resolve(this.cache.labels({ text: latest.text, ...latest.request }));
  }
}

if (typeof document === 'undefined' && 'importScripts' in globalThis) {
  const scope = globalThis as typeof globalThis & Pick<Worker, 'onmessage' | 'postMessage'>;
  const cache = new StatisticsCache();
  scope.onmessage = ({ data }: MessageEvent<WorkerRequest>) => scope.postMessage(cache.labels(data));
}
