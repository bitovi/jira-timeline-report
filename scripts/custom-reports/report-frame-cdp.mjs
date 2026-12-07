// Reaches the custom report frame over CDP (spec/045). The report is a `srcdoc` frame inside the
// report frame page; that page is its own target (out-of-process, cross-site), and the report runs in
// the same process, so it's found as a child frame of that target, not as a target of its own.

/** The report frame page's target: an iframe target of exactly this page, never of another tab. */
export async function findReportFrameTarget(cdpBase, pageTargetId) {
  const targets = await (await fetch(`${cdpBase}/json/list`)).json();
  return (
    targets.find(
      (t) => t.type === 'iframe' && t.parentId === pageTargetId && new URL(t.url).pathname.endsWith('/report-frame'),
    ) ?? null
  );
}

/** Evaluates `expression` in the report's own frame (the frame page's child), or `null` if none yet. */
export async function evaluateInReport(target, expression) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let nextId = 1;
  const pending = new Map();
  const contexts = [];
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    } else if (message.method === 'Runtime.executionContextCreated') {
      contexts.push(message.params.context);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = nextId++;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });

  try {
    const { result } = await send('Page.getFrameTree');
    // The report, not the frame page's short-lived WebRTC check (named `probe`).
    const reportFrame = result.frameTree.childFrames?.find(
      (child) => child.frame.url === 'about:srcdoc' && child.frame.name !== 'probe',
    );
    if (!reportFrame) return null;
    // Enabling Runtime reports every existing execution context; the report's is its frame's default one.
    await send('Runtime.enable');
    const context = contexts.find((c) => c.auxData?.frameId === reportFrame.frame.id && c.auxData?.isDefault);
    if (!context) return null;
    const reply = await send('Runtime.evaluate', {
      expression,
      contextId: context.id,
      returnByValue: true,
      awaitPromise: true,
    });
    const { result: value, exceptionDetails } = reply.result ?? {};
    if (exceptionDetails) return { error: exceptionDetails.exception?.description ?? exceptionDetails.text };
    return { value: value?.value };
  } finally {
    ws.close();
  }
}
