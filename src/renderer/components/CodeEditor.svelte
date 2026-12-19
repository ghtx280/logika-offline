<script lang="ts">
  import { EditorView, keymap } from '@codemirror/view';
  import { basicSetup } from 'codemirror';
  import { indentLess, indentMore } from '@codemirror/commands';
  import { Compartment, EditorState } from '@codemirror/state';
  import { python } from '@codemirror/lang-python';
  import { HighlightStyle, getIndentUnit, indentString, indentUnit, syntaxHighlighting } from '@codemirror/language';
  import { tags as t } from '@lezer/highlight';
  import { onMount, onDestroy } from 'svelte';

  let { value = '', onchange, editable = true, class: className = '', wrap = false, onhscroll }: {
    value?: string; onchange?: (v: string) => void; editable?: boolean; class?: string; wrap?: boolean; onhscroll?: (has: boolean) => void;
  } = $props();

  const darkHighlight = HighlightStyle.define([
    { tag: t.comment, color: '#8a8fa3', fontStyle: 'italic' },
    { tag: t.string, color: '#a7d7a0' }, { tag: t.number, color: '#f5a97f' },
    { tag: t.bool, color: '#f5a97f' }, { tag: t.null, color: '#f5a97f' },
    { tag: t.keyword, color: '#c9a7ff' }, { tag: t.controlKeyword, color: '#c9a7ff' },
    { tag: t.operatorKeyword, color: '#c9a7ff' }, { tag: t.operator, color: '#89ddff' },
    { tag: t.punctuation, color: '#b8b5cc' },
    { tag: t.function(t.variableName), color: '#82aaff' }, { tag: t.function(t.propertyName), color: '#82aaff' },
    { tag: t.variableName, color: '#e8e6f5' }, { tag: t.typeName, color: '#ffd479' },
    { tag: t.className, color: '#ffd479' }, { tag: t.propertyName, color: '#89ddff' },
    { tag: t.meta, color: '#b8b5cc' }, { tag: t.invalid, color: '#ff7a7a' },
  ]);
  const darkTheme = EditorView.theme({
    '&': { color: '#e8e6f5', backgroundColor: '#282833' },
    '.cm-content': { caretColor: '#c9a7ff' },
    '.cm-gutters': { backgroundColor: '#22222c', color: '#7a7a8c', borderRight: '1px solid #343444' },
    '.cm-activeLine': { backgroundColor: 'rgba(124,58,237,0.14)' },
    '.cm-activeLineGutter': { backgroundColor: 'rgba(124,58,237,0.22)', color: '#e8e6f5' },
    '.cm-selectionBackground': { backgroundColor: 'rgba(124,58,237,0.38)' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': { backgroundColor: 'rgba(124,58,237,0.62)' },
    '.cm-tooltip': { backgroundColor: '#2f2f42', border: '1px solid #4a4a66', color: '#e8e6f5' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: '#6d28d9', color: '#ffffff' },
    '.cm-tooltip-autocomplete > ul > li': { color: '#e8e6f5' },
    '.cm-completionDetail': { color: '#9a94b5', fontStyle: 'italic' },
    '.cm-search': { backgroundColor: '#2f2f42', color: '#e8e6f5' },
    '.cm-search input': { backgroundColor: '#22222c', color: '#e8e6f5', border: '1px solid #4a4a66' },
  }, { dark: true });
  const editableComp = new Compartment();
  const wrapComp = new Compartment();
  let el: HTMLDivElement;
  let view: EditorView | null = null;
  let syncing = false;
  let lastHScroll = false;
  let ro: ResizeObserver | null = null;

  function checkHScroll() {
    if (!view) return;
    const sc = view.scrollDOM;
    const has = sc.scrollWidth > sc.clientWidth + 1;
    if (has !== lastHScroll) {
      lastHScroll = has;
      onhscroll?.(has);
    }
  }
  // Tab у базовому CodeMirror не прив'язаний і просто перекидає фокус:
  // без виділення вставляємо відступ (4 пробіли) у всіх курсорів,
  // з виділенням — відступаємо рядки; Shift-Tab знімає відступ.
  function tabIndent(v: EditorView): boolean {
    if (v.state.selection.ranges.some((r) => !r.empty)) return indentMore(v);
    const unit = indentString(v.state, getIndentUnit(v.state));
    v.dispatch(v.state.update(v.state.replaceSelection(unit), { scrollIntoView: true, userEvent: 'input.type' }));
    return true;
  }
  onMount(() => {
    view = new EditorView({
      doc: value,
      extensions: [
        keymap.of([{ key: 'Tab', run: tabIndent, shift: indentLess, preventDefault: true }]),
        indentUnit.of('    '),
        basicSetup, syntaxHighlighting(darkHighlight), darkTheme, python(),
        wrapComp.of(wrap ? EditorView.lineWrapping : []),
        editableComp.of([EditorView.editable.of(editable), EditorState.readOnly.of(!editable)]),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !syncing) onchange?.(view!.state.doc.toString());
          checkHScroll();
        }),
      ],
      parent: el,
    });
    ro = new ResizeObserver(() => checkHScroll());
    ro.observe(el);
    requestAnimationFrame(checkHScroll);
    return () => { ro?.disconnect(); ro = null; view?.destroy(); view = null; };
  });
  $effect(() => {
    if (!view) return;
    if (view.state.doc.toString() !== value) {
      syncing = true;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
      syncing = false;
      requestAnimationFrame(checkHScroll);
    }
  });
  $effect(() => {
    if (!view) return;
    view.dispatch({ effects: editableComp.reconfigure([EditorView.editable.of(editable), EditorState.readOnly.of(!editable)]) });
  });
  $effect(() => {
    if (!view) return;
    view.dispatch({ effects: wrapComp.reconfigure(wrap ? EditorView.lineWrapping : []) });
    requestAnimationFrame(checkHScroll);
  });
  export function getDoc() { return view?.state.doc.toString() ?? value; }
</script>
<div bind:this={el} class="h-full min-h-[150px] w-full overflow-hidden {className}"></div>
