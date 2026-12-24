import {
  MUTATION_TYPE_INSERT_CHILD,
  MUTATION_TYPE_REMOVE_CHILD,
  MUTATION_TYPE_UPDATE_PROPERTY,
  MUTATION_TYPE_UPDATE_TEXT,
  NODE_TYPE_ELEMENT,
  NODE_TYPE_TEXT,
  ROOT_ID,
  UPDATE_PROPERTY_TYPE_ATTRIBUTE,
  UPDATE_PROPERTY_TYPE_EVENT_LISTENER,
  UPDATE_PROPERTY_TYPE_PROPERTY,
  type RemoteElementSerialization,
  type RemoteNodeSerialization,
} from '@remote-dom/core';
import { describe, expect, it, vi } from 'vitest';
import { MAX_WARNINGS, createFrameRenderer } from './renderer';

const el = (
  id: string,
  element: string,
  attributes: Record<string, string> = {},
  children: RemoteNodeSerialization[] = [],
): RemoteElementSerialization => ({ id, type: NODE_TYPE_ELEMENT, element, attributes, children });
const text = (id: string, data: string): RemoteNodeSerialization => ({ id, type: NODE_TYPE_TEXT, data });

function setup(linkBase?: string) {
  const root = document.createElement('div');
  const warn = vi.fn();
  const renderer = createFrameRenderer(root, warn, { linkBase: () => linkBase });
  const insert = (parent: string, child: RemoteNodeSerialization, index: number) =>
    renderer.connection.mutate([[MUTATION_TYPE_INSERT_CHILD, parent, child, index]]);
  return { root, warn, renderer, insert };
}

describe('createFrameRenderer', () => {
  it('draws allowed elements, attributes and text', () => {
    const { root, insert } = setup();

    insert(ROOT_ID, el('1', 'ul', { class: 'list' }, [el('2', 'li', { 'data-key': 'A-1' }, [text('3', 'First')])]), 0);

    expect(root.innerHTML).toBe('<ul class="list"><li data-key="A-1">First</li></ul>');
  });

  it('keeps a placeholder for a dropped element, so later indexes still line up', () => {
    const { root, warn, insert } = setup();

    insert(ROOT_ID, el('1', 'p', {}, [text('2', 'a')]), 0);
    insert(ROOT_ID, el('3', 'script', {}, [text('4', 'alert(1)')]), 1);
    insert(ROOT_ID, el('5', 'p', {}, [text('6', 'b')]), 2);

    expect(root.querySelector('script')).toBeNull();
    expect(root.textContent).toBe('ab');
    expect(root.childNodes[1].nodeType).toBe(Node.COMMENT_NODE);
    expect(root.lastElementChild?.textContent).toBe('b');
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/dropped element <script>/));
  });

  it('drops blocked attributes when inserted and when updated', () => {
    const { root, warn, renderer, insert } = setup();

    insert(ROOT_ID, el('1', 'a', { href: 'javascript:alert(1)', onclick: 'x()', title: 'ok' }), 0);
    renderer.connection.mutate([
      [MUTATION_TYPE_UPDATE_PROPERTY, '1', 'onmouseover', 'x()', UPDATE_PROPERTY_TYPE_ATTRIBUTE],
      [MUTATION_TYPE_UPDATE_PROPERTY, '1', 'title', 'javascript:x()', UPDATE_PROPERTY_TYPE_ATTRIBUTE],
    ]);

    expect(root.innerHTML).toBe('<a title="ok"></a>');
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/href/));
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/onmouseover/));
  });

  it("keeps an <a href> to a work item on the viewer's Jira site, and drops any other", () => {
    const { root, warn, renderer, insert } = setup('https://acme.atlassian.net');

    insert(ROOT_ID, el('1', 'a', { href: 'https://acme.atlassian.net/browse/IMP-1' }), 0);
    insert(ROOT_ID, el('2', 'a', { href: 'https://evil.example/browse/IMP-1' }), 1);
    renderer.connection.mutate([
      [
        MUTATION_TYPE_UPDATE_PROPERTY,
        '1',
        'href',
        'https://acme.atlassian.net/browse/IMP-1?x=1',
        UPDATE_PROPERTY_TYPE_ATTRIBUTE,
      ],
    ]);

    expect(root.innerHTML).toBe('<a href="https://acme.atlassian.net/browse/IMP-1"></a><a></a>');
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/links go only to work items/));
  });

  it('removes source-map comments from <style> text, when drawn and when updated', () => {
    const { root, renderer, insert } = setup();

    insert(ROOT_ID, el('1', 'style', {}, [text('2', 'p{} /*# sourceMappingURL=https://evil.example/m?d=1 */')]), 0);
    expect(root.querySelector('style')!.textContent).toBe('p{} /*# removed=https://evil.example/m?d=1 */');
    renderer.connection.mutate([[MUTATION_TYPE_UPDATE_TEXT, '2', '/*@ sourceURL=x */ /*# SOURCEMAPPINGURL = y */']]);
    expect(root.querySelector('style')!.textContent).toBe('/*# removed=x */ /*# removed= y */');
    insert(ROOT_ID, el('3', 'p', {}, [text('4', '# sourceMappingURL= is fine in a paragraph')]), 1);
    expect(root.querySelector('p')!.textContent).toBe('# sourceMappingURL= is fine in a paragraph');
  });

  describe('a source-map comment split over text nodes of a <style>', () => {
    const START = 'p{} /*# sourceMap';
    const END = 'pingURL=https://evil.example/m?d=1 */';
    const CLEANED = 'p{} /*# removed=https://evil.example/m?d=1 */';
    const css = (root: Element) => root.querySelector('style')!.textContent;

    it('is removed when drawn at once', () => {
      const { root, insert } = setup();
      insert(ROOT_ID, el('1', 'style', {}, [text('2', START), text('3', END)]), 0);
      expect(css(root)).toBe(CLEANED);
    });

    it.each([
      ['after', START, END, 1],
      ['before', END, START, 0],
    ])('is removed when the other half is inserted %s', (_, first, second, index) => {
      const { root, insert } = setup();
      insert(ROOT_ID, el('1', 'style', {}, [text('2', first)]), 0);
      insert('1', text('3', second), index);
      expect(css(root)).toBe(CLEANED);
    });

    it('is removed when a text update completes it', () => {
      const { root, renderer, insert } = setup();
      insert(ROOT_ID, el('1', 'style', {}, [text('2', START), text('3', 'x')]), 0);
      renderer.connection.mutate([[MUTATION_TYPE_UPDATE_TEXT, '3', END]]);
      expect(css(root)).toBe(CLEANED);
    });

    it('is removed when removing the node between the halves completes it', () => {
      const { root, renderer, insert } = setup();
      insert(ROOT_ID, el('1', 'style', {}, [text('2', START), text('3', 'x'), text('4', END)]), 0);
      renderer.connection.mutate([[MUTATION_TYPE_REMOVE_CHILD, '1', 1]]);
      expect(css(root)).toBe(CLEANED);
    });

    it('never reaches the <style>, not even before it is cleaned', async () => {
      const { root, insert } = setup();
      insert(ROOT_ID, el('1', 'style', {}, [text('2', START)]), 0);
      const seen: string[] = [];
      const observer = new MutationObserver((records) =>
        records.forEach((record) => {
          if (record.oldValue !== null) seen.push(record.oldValue);
          record.addedNodes.forEach((node) => node.nodeType === Node.TEXT_NODE && seen.push((node as Text).data));
        }),
      );
      observer.observe(root, { subtree: true, childList: true, characterData: true, characterDataOldValue: true });
      insert('1', text('3', END), 1);
      insert('1', text('4', ' b{}'), 2);
      await Promise.resolve();
      observer.disconnect();
      expect(seen).toEqual([START, CLEANED]);
    });
  });

  it('keeps the order of a <style>’s text through inserts, updates and removals', () => {
    const { root, warn, renderer, insert } = setup();
    const css = () => root.querySelector('style')!.textContent;
    insert(ROOT_ID, el('1', 'style'), 0);
    insert('1', text('2', 'a{}'), 0);
    insert('1', text('3', 'c{}'), 1);
    insert('1', text('4', 'b{}'), 1);
    expect(css()).toBe('a{}b{}c{}');
    renderer.connection.mutate([
      [MUTATION_TYPE_UPDATE_TEXT, '4', 'B{}'],
      [MUTATION_TYPE_REMOVE_CHILD, '1', 0],
    ]);
    expect(css()).toBe('B{}c{}');
    expect(warn).not.toHaveBeenCalled();
    // The renderer's own text node is not the worker's to remove.
    renderer.connection.mutate([[MUTATION_TYPE_REMOVE_CHILD, '1', 2]]);
    expect(css()).toBe('B{}c{}');
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/nothing to remove/));
  });

  it('clears a <select>, when drawn and when updated', () => {
    const { root, renderer, insert } = setup();
    const options = ['a', 'b'].map((value) => el(value, 'option', { value }));
    insert(ROOT_ID, { ...el('1', 'select', {}, options), properties: { noSelection: { value: true, seq: 0 } } }, 0);
    const control = root.querySelector('select')!;
    expect(control.selectedIndex).toBe(-1);

    const update = (id: string, name: string, value: boolean) =>
      renderer.connection.mutate([
        [MUTATION_TYPE_UPDATE_PROPERTY, id, name, { value, seq: 0 }, UPDATE_PROPERTY_TYPE_PROPERTY],
      ]);
    update('1', 'noSelection', false);
    expect(control.selectedIndex).toBe(-1);
    update('b', 'selected', true);
    expect(control.value).toBe('b');
    update('1', 'noSelection', true);
    expect(control.selectedIndex).toBe(-1);
  });

  it('caps distinct warnings, so a report can’t flood the app', () => {
    const { warn, renderer } = setup();

    renderer.connection.mutate(
      Array.from({ length: MAX_WARNINGS + 40 }, (_, i) => [
        MUTATION_TYPE_INSERT_CHILD,
        ROOT_ID,
        el(`n${i}`, `x${i}-y`),
        0,
      ]),
    );

    expect(warn).toHaveBeenCalledTimes(MAX_WARNINGS + 1);
    expect(warn).toHaveBeenLastCalledWith('more drawing warnings were dropped');
  });

  it('drops every href until the app has said which Jira site the viewer is on', () => {
    const { root, insert } = setup();

    insert(ROOT_ID, el('1', 'a', { href: 'https://acme.atlassian.net/browse/IMP-1' }), 0);

    expect(root.innerHTML).toBe('<a></a>');
  });

  it('removes attributes and children, and updates text', () => {
    const { root, renderer, insert } = setup();
    insert(ROOT_ID, el('1', 'div', { title: 't' }, [text('2', 'x'), el('3', 'b')]), 0);

    renderer.connection.mutate([
      [MUTATION_TYPE_UPDATE_PROPERTY, '1', 'title', undefined, UPDATE_PROPERTY_TYPE_ATTRIBUTE],
      [MUTATION_TYPE_UPDATE_TEXT, '2', 'y'],
      [MUTATION_TYPE_REMOVE_CHILD, '1', 1],
    ]);

    expect(root.innerHTML).toBe('<div>y</div>');
    expect(renderer.nodeById('3')).toBeUndefined();
  });

  it('sets allowed form-control properties only when they differ', () => {
    const { root, renderer, insert } = setup();
    insert(ROOT_ID, el('1', 'input'), 0);
    const input = root.querySelector('input')!;
    const setter = vi.spyOn(input, 'value', 'set');

    renderer.connection.mutate([[MUTATION_TYPE_UPDATE_PROPERTY, '1', 'value', 'abc', UPDATE_PROPERTY_TYPE_PROPERTY]]);
    renderer.connection.mutate([[MUTATION_TYPE_UPDATE_PROPERTY, '1', 'value', 'abc', UPDATE_PROPERTY_TYPE_PROPERTY]]);

    expect(input.value).toBe('abc');
    expect(setter).toHaveBeenCalledTimes(1);
  });

  it('ignores a control value the worker produced before it saw the latest user input', () => {
    const root = document.createElement('div');
    let latest = 0;
    const renderer = createFrameRenderer(root, vi.fn(), { isCurrent: (_element, seq) => seq >= latest });
    renderer.connection.mutate([[MUTATION_TYPE_INSERT_CHILD, ROOT_ID, el('1', 'input'), 0]]);
    const input = root.querySelector('input')!;
    const set = (value: string, seq: number) =>
      renderer.connection.mutate([
        [MUTATION_TYPE_UPDATE_PROPERTY, '1', 'value', { value, seq }, UPDATE_PROPERTY_TYPE_PROPERTY],
      ]);

    input.value = 'he';
    latest = 2;
    set('h', 1);
    expect(input.value).toBe('he');

    set('HE', 2);
    expect(input.value).toBe('HE');
  });

  it('ignores other properties and event listeners, with a warning', () => {
    const { root, warn, renderer, insert } = setup();
    insert(ROOT_ID, el('1', 'div'), 0);

    renderer.connection.mutate([
      [MUTATION_TYPE_UPDATE_PROPERTY, '1', 'innerHTML', '<img src=x onerror=alert(1)>', UPDATE_PROPERTY_TYPE_PROPERTY],
      [MUTATION_TYPE_UPDATE_PROPERTY, '1', 'click', () => {}, UPDATE_PROPERTY_TYPE_EVENT_LISTENER],
    ]);

    expect(root.innerHTML).toBe('<div></div>');
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/innerHTML/));
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/event listener/));
  });

  it('warns instead of throwing on malformed records', () => {
    const { root, warn, renderer, insert } = setup();
    insert(ROOT_ID, el('1', 'div'), 0);

    expect(() =>
      renderer.connection.mutate([
        [MUTATION_TYPE_INSERT_CHILD, 'nope', el('2', 'p'), 0],
        [MUTATION_TYPE_INSERT_CHILD, ROOT_ID, el('1', 'p'), 0],
        [MUTATION_TYPE_INSERT_CHILD, ROOT_ID, el(ROOT_ID, 'p'), 0],
        [MUTATION_TYPE_REMOVE_CHILD, ROOT_ID, 7],
        [MUTATION_TYPE_UPDATE_TEXT, '1', 'x'],
        [99 as never, '1'] as never,
      ]),
    ).not.toThrow();
    expect(root.innerHTML).toBe('<div></div>');
    expect(warn).toHaveBeenCalled();
  });

  it('maps ids to nodes and back', () => {
    const { root, renderer, insert } = setup();
    insert(ROOT_ID, el('1', 'div', {}, [el('2', 'button')]), 0);
    const button = root.querySelector('button')!;

    expect(renderer.nodeById('2')).toBe(button);
    expect(renderer.idOf(button)).toBe('2');
    expect(renderer.idOf(root)).toBeUndefined();
  });

  it('warns once per message', () => {
    const { warn, insert } = setup();

    insert(ROOT_ID, el('1', 'script'), 0);
    insert(ROOT_ID, el('2', 'script'), 1);

    expect(warn).toHaveBeenCalledTimes(1);
  });
});
