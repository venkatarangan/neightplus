import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Controller, type Action, type Document, type Draft, type SaveState } from './controller.ts';

const original: Document = { id: 1, name: 'குறிப்பு.md', text: 'saved', mixed: false };
const opened: Document = { id: 2, name: 'opened.txt', text: 'new text', mixed: false };

function harness() {
  const app = {
    text: 'draft', dirty: false, frozen: false, active: 1 as number | null,
    snapshot: null as Draft | null, status: {} as SaveState, backgroundCalls: 0, recoveriesCleared: 0,
    choice: 'cancel' as 'save' | 'discard' | 'cancel',
    allowConversion: false, retry: false, accept: true, finish: [] as boolean[],
    guards: 0, errors: 0, saveCalls: [] as boolean[],
    pick: async (): Promise<Document | null> => opened,
    save: async (text: string, saveAs: boolean): Promise<Document | null> => ({
      ...original, id: 3, text, name: saveAs ? 'copy.txt' : original.name,
    }),
  };
  const controller = new Controller({
    text: () => app.text, accepts: () => app.accept,
    freeze: value => { app.frozen = value; },
    replace: text => { app.text = text; },
    display: (_, dirty, status) => { app.dirty = dirty; app.status = status; },
    guard: async () => { app.guards++; return app.choice; },
    convert: async () => app.allowConversion,
    error: async () => { app.errors++; },
    retrySaveAs: async () => app.retry,
  }, {
    pick: () => app.pick(),
    activate: async id => { app.active = id; },
    save: async (text, saveAs, _convert, background) => {
      assert.equal(app.frozen, !background);
      if (background) app.backgroundCalls++;
      app.saveCalls.push(saveAs);
      const saved = await app.save(text, saveAs);
      if (saved) app.active = saved.id;
      return saved;
    },
    finish: async approved => { app.finish.push(approved); },
  }, {
    checkpoint: async draft => { app.snapshot = draft; },
    clear: async () => { app.snapshot = null; app.recoveriesCleared++; },
  });
  controller.document = original;
  return { app, controller };
}

for (const action of ['new', 'open', 'close', 'quit'] as const) {
  for (const policy of ['reverted', 'cancel', 'discard', 'save'] as const) {
    test(`${action} with ${policy}`, async () => {
      const { app, controller } = harness();
      if (policy === 'reverted') {
        app.text = original.text;
        assert.equal(controller.dirty, false);
      } else app.choice = policy;
      await controller.run(action);
      assert.equal(app.guards, policy === 'reverted' ? 0 : 1);
      const terminal = action === 'close' || action === 'quit';
      assert.deepEqual(app.finish, terminal ? [policy !== 'cancel'] : []);
      if (policy === 'cancel') {
        assert.deepEqual([app.active, app.text, app.dirty], [1, 'draft', true]);
      } else if (action === 'new') {
        assert.deepEqual([app.active, app.text, app.dirty], [null, '', false]);
      } else if (action === 'open') {
        assert.deepEqual([app.active, app.text, app.dirty], [2, opened.text, false]);
      } else {
        assert.equal(app.active, policy === 'save' ? 3 : 1);
        assert.equal(app.dirty, policy === 'discard');
      }
      assert.equal(app.frozen, false);
    });
  }
}

for (const failure of ['picker cancel', 'invalid UTF-8', 'unsupported control']) {
  test(`Discard and ${failure} retain original document`, async () => {
    const { app, controller } = harness();
    app.choice = 'discard';
    app.accept = failure !== 'unsupported control';
    if (failure === 'picker cancel') app.pick = async () => null;
    if (failure === 'invalid UTF-8') app.pick = async () => { throw new Error(failure); };
    await controller.run('open');
    assert.equal(controller.document, original);
    assert.deepEqual([app.active, app.text, app.dirty], [1, 'draft', true]);
    assert.equal(app.errors, failure === 'picker cancel' ? 0 : 1);
  });
}

for (const failure of ['cancelled Save As', 'failed overwrite', 'declined conversion']) {
  test(`${failure} blocks guarded Close`, async () => {
    const { app, controller } = harness();
    app.choice = 'save';
    if (failure === 'cancelled Save As') {
      app.retry = true;
      app.save = async (_, saveAs) => {
        if (saveAs) return null;
        throw new Error('replacement refused');
      };
    } else if (failure === 'failed overwrite') {
      app.save = async () => { throw new Error('replacement refused'); };
    } else {
      controller.document = { ...original, mixed: true };
    }
    await controller.run('close');
    assert.deepEqual(app.finish, [false]);
    assert.deepEqual([app.active, app.text, app.dirty], [1, 'draft', true]);
    assert.deepEqual(app.saveCalls, failure === 'cancelled Save As' ? [false, true] :
      failure === 'failed overwrite' ? [false] : []);
  });
}

test('Successful save before cancelled Open survives', async () => {
  const { app, controller } = harness();
  app.choice = 'save';
  app.pick = async () => null;
  await controller.run('open');
  assert.deepEqual([app.active, app.text, app.dirty], [3, 'draft', false]);
});

test('Repeated Quit during Save finishes once', async () => {
  const { app, controller } = harness();
  app.choice = 'save';
  let complete!: (value: Document) => void;
  app.save = () => new Promise(resolve => { complete = resolve; });
  const saving = controller.run('quit');
  await Promise.resolve();
  await Promise.all([controller.run('quit'), controller.run('quit')]);
  complete({ ...original, id: 3, text: 'draft' });
  await saving;
  assert.deepEqual(app.finish, [true]);
  assert.equal(app.dirty, false);
  assert.equal(app.guards, 1);
});

test('Cancelled Quit can be retried', async () => {
  const { app, controller } = harness();
  for (const action of ['quit', 'quit'] as Action[]) {
    await controller.run(action);
    app.choice = 'discard';
  }
  assert.deepEqual(app.finish, [false, true]);
});

test('Save As adopts the successful destination and does not replace text', async () => {
  const { app, controller } = harness();
  await controller.run('saveAs');
  assert.equal(controller.document?.name, 'copy.txt');
  assert.deepEqual([app.active, app.text, app.dirty], [3, 'draft', false]);
});

test('untitled checkpoint never opens a Save As picker', async () => {
  const { app, controller } = harness();
  controller.document = null;
  await controller.checkpoint(true);
  assert.deepEqual(app.snapshot, { name: 'Untitled', text: 'draft' });
  assert.deepEqual(app.saveCalls, []);
});

test('failed auto-save is quiet, keeps the destination and leaves a recovery copy', async () => {
  const { app, controller } = harness();
  app.save = async () => { throw new Error('Destination refused replacement'); };
  await controller.checkpoint(true);
  assert.equal(app.backgroundCalls, 1);
  assert.equal(app.errors, 0);
  assert.equal(app.status.failure, 'Destination refused replacement');
  assert.equal(controller.document, original);
  assert.equal(app.snapshot?.text, 'draft');
  assert.equal(app.dirty, true);
});

test('an edit during background save stays dirty and is checkpointed', async () => {
  const { app, controller } = harness();
  let resolveSave!: (value: Document) => void;
  app.save = () => new Promise(resolve => { resolveSave = resolve; });
  const writing = controller.checkpoint(true);
  while (!resolveSave) await Promise.resolve();
  app.text = 'newer draft';
  resolveSave({ ...original, text: 'draft' });
  await writing;
  assert.equal(controller.document?.text, 'draft');
  assert.equal(app.snapshot?.text, 'newer draft');
  assert.equal(app.dirty, true);
});

test('failed or cancelled replacement Open preserves its recovery copy', async () => {
  const { app, controller } = harness();
  await controller.checkpoint(false);
  app.choice = 'discard';
  app.pick = async () => null;
  await controller.run('open');
  assert.equal(app.snapshot?.text, 'draft');
  assert.equal(app.recoveriesCleared, 0);
});

test('recovered content stays unsaved until saved or deliberately discarded', async () => {
  const { app, controller } = harness();
  app.text = original.text;
  const recovered = { text: 'தமிழ் draft', name: 'மீட்பு.md' };
  app.snapshot = recovered;
  await controller.restoreDraft(recovered);
  assert.equal(controller.document, null);
  assert.equal(controller.name, recovered.name);
  assert.equal(controller.dirty, true);
  app.choice = 'cancel';
  await controller.run('close');
  assert.equal(app.snapshot, recovered);
  app.choice = 'discard';
  await controller.run('close');
  assert.equal(app.snapshot, null);
});
