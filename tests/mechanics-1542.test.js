'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const M = require('../src/core/mechanics');

const CHOOSE_HTML = '<p>Фото,опубліковане на сторінку соціальної мережі, яке має текстове доповнення називається </p><p><span data-variant="новина  " id="8c416d65-70b8-48b8-befe-342457738c8f">новина  </span><span data-variant="пост" id="0f94d983-4dab-4651-814c-e585e9423870" data-right-variant="пост">пост</span><span data-variant=" сторіс" id="79c71f69-d7c4-4ca1-88b9-060973a5c9f8"> сторіс</span></p><p><br/></p><p>Хороший пост має містити заголовок, емодзі та</p><p><span data-variant="ціну" id="6f927d28-840e-4824-99de-7098325ad8f7">ціну</span>             <span data-right-variant=" фото" id="c69371b5-c306-418e-a30c-ba35bfc5e91b"> фото</span></p>';
const RIGHT_1 = '0f94d983-4dab-4651-814c-e585e9423870';
const RIGHT_2 = 'c69371b5-c306-418e-a30c-ba35bfc5e91b';
const WRONG_1 = '8c416d65-70b8-48b8-befe-342457738c8f';
const WRONG_2 = '6f927d28-840e-4824-99de-7098325ad8f7';

function checkKeyboard(M) {
  const task = { mechanicType: 'KEYBOARD', contentExtra: { taskText: "я тепер знаю базові поняття комп'ютера" } };
  assert.equal(M.keyboardGrade(task, "я тепер знаю базові поняття комп'ютера").allCorrect, true);
  assert.equal(M.keyboardGrade(task, "я тепер знаю базові поняття комп'ютера   ").allCorrect, true);
  assert.equal(M.keyboardGrade(task, "Я тепер знаю базові поняття комп'ютера").allCorrect, false);
  assert.equal(M.keyboardGrade(task, 'я тепер знаю базові поняття комп’ютера').allCorrect, false);
  assert.equal(M.keyboardGrade(task, "я тепер знаю базові поняття комп'ютера!").allCorrect, false);
  assert.equal(M.keyboardGrade(task, "я тепер знаю  базові поняття комп'ютера").allCorrect, false);
  assert.equal(M.keyboardGrade(task, " я тепер знаю базові поняття комп'ютера").allCorrect, false);
  assert.equal(M.keyboardGrade(task, '').allCorrect, false);
  assert.equal(M.keyboardGrade(task, "я тепер знаю базові поняття комп'ютер").allCorrect, false);
  const partial = M.keyboardGrade(task, "я тепер знаю");
  assert.equal(partial.allCorrect, false);
  assert.ok(partial.correct > 0 && partial.correct < partial.total);

  const trailingTask = { mechanicType: 'KEYBOARD', contentExtra: { taskText: 'Сьогодні я пробую писати великі літери. ' } };
  assert.equal(M.keyboardGrade(trailingTask, 'Сьогодні я пробую писати великі літери.').allCorrect, true);
  assert.equal(M.keyboardGrade({ mechanicType: 'KEYBOARD', contentExtra: { taskText: 'Canva. Google forms.' } }, 'Canva. Google forms.').allCorrect, true);

  const multiline = { mechanicType: 'KEYBOARD', contentExtra: { taskText: 'Перший рядок\nДругий рядок' } };
  assert.equal(M.keyboardGrade(multiline, 'Перший рядок\r\nДругий рядок\r\n').allCorrect, true);
  assert.equal(M.keyboardGrade({ mechanicType: 'KEYBOARD', contentExtra: { taskText: '' } }, '').allCorrect, false);
}

test('KEYBOARD: точний збіг, хвіст, регістр, апостроф, пунктуація, порожній ввід', () => {
  checkKeyboard(M);
});

test('CHOOSE_SELECTED_WORD: групи за блоками та оцінка вибору', () => {
  const task = { mechanicType: 'CHOOSE_SELECTED_WORD', contentExtra: { html: CHOOSE_HTML } };
  const groups = M.chooseSelectedWordGroups(CHOOSE_HTML);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].ids, [WRONG_1, RIGHT_1, '79c71f69-d7c4-4ca1-88b9-060973a5c9f8']);
  assert.deepEqual(groups[0].rightIds, [RIGHT_1]);
  assert.deepEqual(groups[1].rightIds, [RIGHT_2]);

  assert.equal(M.chooseSelectedWordGrade(task, [RIGHT_1, RIGHT_2]).allCorrect, true);
  assert.equal(M.chooseSelectedWordGrade(task, { selectedIds: [RIGHT_2, RIGHT_1] }).allCorrect, true);
  assert.equal(M.chooseSelectedWordGrade(task, [RIGHT_1]).allCorrect, false);
  assert.equal(M.chooseSelectedWordGrade(task, [WRONG_1, RIGHT_2]).allCorrect, false);
  assert.equal(M.chooseSelectedWordGrade(task, [WRONG_1, WRONG_2]).allCorrect, false);
  assert.equal(M.chooseSelectedWordGrade(task, [RIGHT_1, RIGHT_2, WRONG_1]).allCorrect, false);
  assert.equal(M.chooseSelectedWordGrade(task, []).allCorrect, false);
  assert.equal(M.chooseSelectedWordGrade(task, ['stray-id']).allCorrect, false);
});

test('mechanics 1542: TS-версія збігається з core JS', async () => {
  const TS = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'lib', 'mechanics.ts')).href);
  checkKeyboard(TS);
  const task = { mechanicType: 'CHOOSE_SELECTED_WORD', contentExtra: { html: CHOOSE_HTML } };
  assert.equal(TS.chooseSelectedWordGrade(task, [RIGHT_1, RIGHT_2]).allCorrect, true);
  assert.equal(TS.chooseSelectedWordGrade(task, [WRONG_1, RIGHT_2]).allCorrect, false);
  assert.deepEqual(TS.chooseSelectedWordGroups(CHOOSE_HTML), M.chooseSelectedWordGroups(CHOOSE_HTML));
});
