'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../src/core/mechanics');

test('choice: мультивибір за множиною', () => {
  const task = { questionList: [{ answerList: [{ id: 'a', isCorrect: true }, { id: 'b', isCorrect: false }, { id: 'c', isCorrect: true }] }] };
  assert.equal(M.choiceGrade(task, [['c', 'a']]).allCorrect, true);
  assert.equal(M.choiceGrade(task, [['a']]).allCorrect, false);
});

test('gap: платформа вкладена форма + плоска', () => {
  assert.deepEqual(M.gapValuesFromSaved({ gapMap: { x: { span1: 'input' }, y: { span2: 'print' } } }), { span1: 'input', span2: 'print' });
  assert.deepEqual(M.gapValuesFromSaved({ gapMap: { span1: 'input' } }), { span1: 'input' });
  assert.equal(M.gapGrade({ s1: 'Input', s2: 'print' }, { s1: ' input ', s2: 'x' }).correct, 1);
});

test('python auto: очікується з <pre>, нормалізація, input-fallback', () => {
  const NL = String.fromCharCode(10), CR = String.fromCharCode(13);
  const task = { mechanicType: 'PYTHON', result: { resultCheck: 'auto' }, subTaskList: [{ title: 'Очікуваний результат', description: '<pre class="ql-syntax"><span class="hljs-built_in">Hello,</span> world!' + NL + '</pre>' }] };
  assert.equal(M.expectedOutput(task), 'Hello, world!');
  assert.equal(M.pythonAutoGrade(task, { code: 0, stdout: 'Hello, world!  ' + CR + NL, stderr: '' }).allCorrect, true);
  const bad = M.pythonAutoGrade(task, { code: 0, stdout: 'Hello world', stderr: '' });
  assert.equal(bad.allCorrect, false); assert.equal(bad.reason, 'mismatch');
  const manual = { mechanicType: 'PYTHON', result: { resultCheck: 'manual' }, subTaskList: task.subTaskList };
  assert.equal(M.pythonAutoGrade(manual, { code: 0, stdout: 'Hello, world!', stderr: '' }).applicable, false);
  const imgTask = { mechanicType: 'PYTHON', result: { resultCheck: 'auto' }, subTaskList: [{ title: 'Очікуваний результат', description: '<p><img src="x.png"></p>' }] };
  assert.equal(M.expectedOutput(imgTask), null);
  const eof = M.pythonAutoGrade(task, { code: 1, stdout: '', stderr: 'EOFError: EOF when reading a line' });
  assert.equal(eof.applicable, false); assert.equal(eof.reason, 'input');
  const err = M.pythonAutoGrade(task, { code: 1, stdout: '', stderr: 'Traceback...' + NL + 'NameError: name x is not defined' });
  assert.equal(err.reason, 'error'); assert.match(err.error, /NameError/);
  const to = M.pythonAutoGrade(task, { code: -2, stdout: '', stderr: '', timedOut: true });
  assert.equal(to.reason, 'timeout');
});

test('python auto: анотації платформи #вводить користувач / #результат', () => {
  const html = '<pre>Скільки коштує скін? 20 #вводить користувач\nСкільки у вас на рахунку? 50 #вводить користувач\nЧи може гравець придбати обраний скін: True #результат\n</pre>';
  const task = { mechanicType: 'PYTHON', result: { resultCheck: 'auto' }, subTaskList: [{ title: 'Очікуваний результат', description: html }] };
  const spec = M.expectedSpec(task);
  assert.equal(spec.applicable, true);
  assert.equal(spec.annotated, true);
  assert.deepEqual(spec.inputs, ['20', '50']);
  assert.equal(M.runStdinForTask(task), '20\n50\n');
  const ok = M.pythonAutoGrade(task, { code: 0, stdout: 'Скільки коштує скін? Скільки у вас на рахунку? Чи може гравець придбати обраний скін: True\n', stderr: '' });
  assert.equal(ok.allCorrect, true);
  const bad = M.pythonAutoGrade(task, { code: 0, stdout: 'Скільки коштує скін? Скільки у вас на рахунку? Чи може гравець придбати обраний скін: False\n', stderr: '' });
  assert.equal(bad.allCorrect, false);
});

test('sequence: прапорці колонок disableOrderCheckingInsideColumn / enableDndBetweenColumns', () => {
  const item = (id) => ({ value: { id } });
  const task = { contentExtra: { disableOrderCheckingInsideColumn: true, enableDndBetweenColumns: true, columns: [
    { id: 'c1', items: [item('i1'), item('i2')] },
    { id: 'c2', items: [item('j1'), item('j2')] },
  ] } };
  // порядок у колонці не важливий — важлива належність
  const saved = [{ id: 'c1', items: [item('i2'), item('i1')] }, { id: 'c2', items: [item('j2'), item('j1')] }];
  assert.equal(M.sequenceGrade(task, saved).allCorrect, true);
  // без прапорця — порядок важливий
  const strict = { contentExtra: { columns: task.contentExtra.columns } };
  assert.equal(M.sequenceGrade(strict, saved).allCorrect, false);
  // елемент переставлено в іншу колонку — неправильно
  const moved = [{ id: 'c1', items: [item('i1'), item('j2')] }, { id: 'c2', items: [item('j1'), item('i2')] }];
  assert.equal(M.sequenceGrade(task, moved).correct, 2);
});

test('match/dnd: pairGrade та детерміноване перемішування', () => {
  const mk = (fid, sid) => ({ firstPart: { value: { id: fid } }, secondPart: { value: { id: sid } } });
  const pairs = [mk('f1', 's1'), mk('f2', 's2')];
  assert.equal(M.pairGrade(pairs, [mk('f1', 's1'), mk('f2', 'sX')], 'firstPart', 'secondPart').correct, 1);
  const a = M.shuffled([1, 2, 3, 4, 5], 'seed-1');
  const b = M.shuffled([1, 2, 3, 4, 5], 'seed-1');
  assert.deepEqual(a, b);
  assert.deepEqual([...a].sort(), [1, 2, 3, 4, 5]);
});

test('itemText: картинка має підпис-заглушку', () => {
  assert.equal(M.itemText({ type: 'image', value: { mediaDto: { id: 5 } } }), '[картинка 5]');
});


function checkAutoGrade(M) {
  const inputTask = { mechanicType: 'PYTHON', result: { resultCheck: 'auto' }, subTaskList: [{
    title: 'Очікуваний результат',
    description: '<pre>Input: Введіть ширину:  20\nInput: Введіть довжину:  30\nДля огорожі потрібно 100.8 метрів сітки.\n</pre>'
  }] };
  const spec = M.expectedSpec(inputTask);
  assert.equal(spec.annotated, true);
  assert.deepEqual(spec.inputs, ['20', '30']);
  assert.equal(M.runStdinForTask(inputTask), '20\n30\n');
  assert.equal(M.pythonAutoGrade(inputTask, { code: 0, stdout: 'Введіть ширину: 20\nВведіть довжину: 30\nДля огорожі потрібно 100.8 метрів сітки.\n', stderr: '' }).allCorrect, true);
  assert.equal(M.pythonAutoGrade(inputTask, { code: 0, stdout: 'Для огорожі потрібно 100.9 метрів сітки.', stderr: '' }).allCorrect, false);

  const colonTask = { mechanicType: 'PYTHON', result: { resultCheck: 'auto' }, subTaskList: [{
    title: 'Очікуваний результат',
    description: '<pre>Кого торкнувся привид: pacman або eat? pacman #вводить користувач\nПривид з’їв Pac-Man. #результат\n</pre>'
  }] };
  assert.deepEqual(M.expectedSpec(colonTask).inputs, ['pacman']);
  assert.equal(M.runStdinForTask(colonTask), 'pacman\n');

  const shortTask = { mechanicType: 'PYTHON', result: { resultCheck: 'auto' }, subTaskList: [{
    title: 'Очікуваний результат',
    description: '<pre>5 #результат\n</pre>'
  }] };
  assert.equal(M.pythonAutoGrade(shortTask, { code: 0, stdout: '15', stderr: '' }).allCorrect, false);
  assert.equal(M.pythonAutoGrade(shortTask, { code: 0, stdout: '5', stderr: '' }).allCorrect, true);
}

test('python auto: формат Input:/Output:, 9465-подібний colon+question, межі підрядків', () => {
  checkAutoGrade(M);
});

test('python auto: TS-версія рендера поводиться так само, як core JS', async () => {
  const path = require('node:path');
  const { pathToFileURL } = require('node:url');
  const TS = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'lib', 'mechanics.ts')).href);
  checkAutoGrade(TS);
  const task = { mechanicType: 'PYTHON', result: { resultCheck: 'auto' }, subTaskList: [{ title: 'Очікуваний результат', description: '<pre>Hello, world!\n</pre>' }] };
  assert.equal(TS.pythonAutoGrade(task, { code: 0, stdout: 'Hello, world!\r\n', stderr: '' }).allCorrect, true);
});


test('python auto: очікування лише картинкою позначається image-expected', () => {
  const task = { mechanicType: 'PYTHON', result: { resultCheck: 'auto' }, subTaskList: [{ title: 'Очікуваний результат', description: '<p><img src="assets/extracted/x.png"></p>' }] };
  assert.equal(M.expectedSpec(task).reason, 'image-expected');
  assert.equal(M.pythonAutoGrade(task, { code: 0, stdout: 'щось', stderr: '' }).reason, 'image-expected');
  assert.equal(M.pythonAutoGrade(task, { code: 0, stdout: 'щось', stderr: '' }).applicable, false);
});


test('python auto: Quill ql-code-block і одруківка «Очікуємий»', () => {
  const blockTask = { mechanicType: 'PYTHON', result: { resultCheck: 'auto' }, subTaskList: [{
    title: 'Очікуваний результат',
    description: '<div class="ql-code-block-container"><div class="ql-code-block" data-language="plain">Введіть пароль: 1234 //вводить користувач</div><div class="ql-code-block" data-language="plain">Пароль надто короткий. //результат</div></div>'
  }] };
  assert.deepEqual(M.expectedSpec(blockTask).inputs, ['1234']);
  assert.deepEqual(M.expectedSpec(blockTask).expectedLines, ['Пароль надто короткий.']);
  const typoTask = { mechanicType: 'PYTHON', result: { resultCheck: 'auto' }, subTaskList: [{ title: 'Очікуємий результат', description: '<p><img src="assets/extracted/x.png"></p>' }] };
  assert.equal(M.expectedSpec(typoTask).reason, 'image-expected');
});
