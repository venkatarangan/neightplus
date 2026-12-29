export type Action = 'new' | 'open' | 'save' | 'saveAs' | 'close' | 'quit';
export type Document = { id: number; name: string; text: string; mixed: boolean; legacy?: string | null };
export type Draft = { text: string; name: string };
export type SaveState = { failure: string; protectionFailure: string; recovered: boolean };

export interface EditorPort {
  text(): string;
  freeze(frozen: boolean): void;
  replace(text: string): void;
  accepts(text: string): boolean;
  display(name: string, dirty: boolean, state: SaveState): void;
  guard(): Promise<'save' | 'discard' | 'cancel'>;
  convert(format: { legacy?: string | null; mixed: boolean }): Promise<boolean>;
  retrySaveAs(error: unknown): Promise<boolean>;
  error(error: unknown): Promise<void>;
}

export interface NativePort {
  pick(external?: boolean): Promise<Document | null>;
  activate(id: number | null): Promise<void>;
  rename(id: number, name: string): Promise<Pick<Document, 'id' | 'name'>>;
  save(text: string, saveAs: boolean, convert: boolean, background?: boolean, suggested?: string): Promise<Document | null>;
  finish(approved: boolean): Promise<void>;
}

export interface RecoveryPort {
  checkpoint(draft: Draft): Promise<void>;
  clear(): Promise<void>;
}

export class Controller {
  document: Document | null = null;
  busy = false;
  private terminal: Action | null = null;
  private background?: Promise<void>;
  private lastCheckpoint?: Draft;
  private failure = '';
  private protectionFailure = '';
  private draftName = '';
  private recovered = false;
  private retryAt = 0;
  private retryWait = 2500;
  private shownDirty = false;
  private readonly editor: EditorPort;
  private readonly native: NativePort;
  private readonly recovery?: RecoveryPort;

  constructor(editor: EditorPort, native: NativePort, recovery?: RecoveryPort) {
    this.editor = editor;
    this.native = native;
    this.recovery = recovery;
  }

  get name() {
    return this.document?.name ?? (this.draftName || 'Untitled');
  }

  get retryDue() { return this.retryAt > 0 && Date.now() >= this.retryAt; }

  get dirty() {
    return Boolean(this.draftName) || this.editor.text() !== (this.document?.text ?? '');
  }

  refresh() {
    const dirty = this.dirty;
    const reverted = this.shownDirty && !dirty;
    this.shownDirty = dirty;
    this.editor.display(this.name, dirty, {
      failure: this.failure, protectionFailure: this.protectionFailure, recovered: this.recovered,
    });
    if (reverted) void this.checkpoint(false);
  }

  async restoreDraft(draft: Draft) {
    if (this.dirty || this.busy) throw new Error('Save your current writing before recovering another draft.');
    if (!this.editor.accepts(draft.text)) throw new Error('This editor cannot represent the recovered text faithfully.');
    await this.native.activate(null);
    this.document = null;
    this.editor.replace(draft.text);
    this.draftName = draft.name || 'Untitled';
    this.recovered = true;
    this.lastCheckpoint = draft;
    this.refresh();
  }

  async resume(document: Document) {
    if (!this.editor.accepts(document.text)) throw new Error('This editor cannot represent the file contents faithfully.');
    await this.native.activate(document.id);
    this.editor.replace(document.text);
    this.document = document;
    this.refresh();
  }

  async rename(name: string): Promise<void> {
    if (this.busy || name === this.name) return;
    this.busy = true;
    this.editor.freeze(true);
    try {
      if (this.background) await this.background;
      if (this.document) {
        const renamed = await this.native.rename(this.document.id, name);
        this.document = { ...this.document, ...renamed };
      } else {
        this.draftName = name;
      }
      if (this.dirty) await this.writeCheckpoint({ text: this.editor.text(), name: this.name });
    } finally {
      await this.unfreeze();
    }
  }

  async run(action: Action, external = false): Promise<void> {
    const terminal = action === 'close' || action === 'quit';
    if (this.busy) {
      if (terminal) this.terminal = action;
      return;
    }
    this.busy = true;
    this.editor.freeze(true);
    let approved = false;
    try {
      if (this.background) await this.background;
      if (action === 'save' || action === 'saveAs') {
        await this.save(action === 'saveAs');
        return;
      }
      if (this.dirty) {
        const choice = await this.editor.guard();
        if (choice === 'cancel' || (choice === 'save' && !await this.save(false))) return;
      }
      if (terminal) {
        await this.clearCheckpoint();
        approved = true;
        return;
      }
      const next = action === 'open' ? await this.native.pick(external) : null;
      if (action === 'open' && !next) return;
      const text = next?.text ?? '';
      if (!this.editor.accepts(text)) throw new Error('This editor cannot represent the file contents faithfully.');
      await this.native.activate(next?.id ?? null);
      this.editor.replace(text);
      this.document = next;
      this.draftName = '';
      this.recovered = false;
      this.clearFailure();
      await this.clearCheckpoint();
    } catch (error) {
      await this.editor.error(error);
    } finally {
      try {
        if (terminal) {
          this.terminal = null;
          await this.native.finish(approved);
        }
      } finally {
        await this.unfreeze();
      }
    }
  }

  private async unfreeze() {
    this.busy = false;
    this.editor.freeze(false);
    this.refresh();
    const pending = this.terminal;
    this.terminal = null;
    if (pending) await this.run(pending);
  }

  resetCheckpoint() { this.lastCheckpoint = undefined; }

  checkpoint(autoSave: boolean): Promise<void> {
    if (this.busy) return Promise.resolve();
    if (this.background) return this.background;
    const dirty = this.dirty;
    if (!dirty && !this.lastCheckpoint && !this.protectionFailure) return Promise.resolve();
    const work = dirty ? this.updateRecovery({ text: this.editor.text(), name: this.name }, autoSave) : this.clearCheckpoint();
    this.background = work.finally(() => {
      this.background = undefined;
      this.refresh();
    });
    return this.background;
  }

  private async updateRecovery(draft: Draft, autoSave: boolean) {
    await this.writeCheckpoint(draft);
    if (!this.dirty) {
      if (this.lastCheckpoint || this.protectionFailure) await this.clearCheckpoint();
      return;
    }
    if (!autoSave || !this.document || (this.document.mixed || this.document.legacy)) return;
    try {
      const saved = await this.native.save(draft.text, false, false, true);
      if (saved) await this.didSave(saved, draft.text);
    } catch (error) {
      this.recordFailure(error);
    }
  }

  private recordFailure(error: unknown) {
    this.failure = describe(error);
    this.retryAt = Date.now() + this.retryWait;
    this.retryWait = Math.min(60_000, this.retryWait * 2);
  }

  private clearFailure() {
    this.failure = '';
    this.retryAt = 0;
    this.retryWait = 2500;
  }

  private async writeCheckpoint(draft: Draft) {
    if (!this.recovery || (draft.text === this.lastCheckpoint?.text && draft.name === this.lastCheckpoint.name)) return;
    try {
      await this.recovery.checkpoint(draft);
      this.lastCheckpoint = draft;
      this.protectionFailure = '';
    } catch (error) {
      this.protectionFailure = describe(error);
    }
  }

  private async clearCheckpoint() {
    if (!this.recovery) return;
    try {
      await this.recovery.clear();
      this.lastCheckpoint = undefined;
      this.protectionFailure = '';
    } catch (error) {
      this.protectionFailure = describe(error);
    }
  }

  private async didSave(saved: Document, text: string) {
    this.document = saved;
    this.draftName = '';
    this.recovered = false;
    this.clearFailure();
    if (this.editor.text() === text) await this.clearCheckpoint();
    else await this.writeCheckpoint({ text: this.editor.text(), name: this.name });
    this.refresh();
  }

  private async save(saveAs: boolean): Promise<boolean> {
    const text = this.editor.text();
    const suggested = this.draftName || undefined;
    const convert = Boolean(this.document && (this.document.mixed || this.document.legacy) && this.dirty);
    if (convert && this.document && !await this.editor.convert(this.document)) return false;
    let saved: Document | null;
    try {
      saved = await this.native.save(text, saveAs, convert, false, suggested);
    } catch (error) {
      this.recordFailure(error);
      await this.writeCheckpoint({ text, name: this.name });
      if (!await this.editor.retrySaveAs(error)) return false;
      try {
        saved = await this.native.save(text, true, convert, false, suggested);
      } catch (retryError) {
        this.recordFailure(retryError);
        throw retryError;
      }
    }
    if (!saved) return false;
    await this.didSave(saved, text);
    return true;
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
