'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkCourseDir, checkCoursesIntegrity } = require('../src/core/courseIntegrity');

function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'course-integrity-')); }

function writeCourse(coursesRoot, id, opts = {}) {
  const dir = path.join(coursesRoot, String(id));
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ courseId: id, courseName: 'Курс ' + id }));
  const course = {
    format: 'logika-offline-content', courseId: id,
    lessons: [{ id: 1, units: [{ id: 1, tasks: [{ id: 1, mechanicType: 'CHOICE', media: { localPath: 'assets/pic.png' } }] }] }],
  };
  fs.writeFileSync(path.join(dir, 'course.json'), JSON.stringify(course));
  if (!opts.missingAsset) fs.writeFileSync(path.join(dir, 'assets', 'pic.png'), Buffer.from([1, 2, 3]));
  return dir;
}

test('цілісність курсу: цілий курс проходить перевірку', () => {
  const root = tmpDir();
  try {
    writeCourse(root, 1508);
    const res = checkCourseDir('1508', root);
    assert.equal(res.ok, true);
    assert.equal(res.courseId, '1508');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('цілісність курсу: битий course.json / відсутній asset / відсутній meta.json → broken', () => {
  const root = tmpDir();
  try {
    writeCourse(root, 1508, { missingAsset: true });
    assert.equal(checkCourseDir('1508', root).ok, false);
    assert.match(checkCourseDir('1508', root).problem, /немає файлів: assets\/pic\.png/);

    writeCourse(root, 1542);
    fs.writeFileSync(path.join(root, '1542', 'course.json'), '{not json');
    assert.equal(checkCourseDir('1542', root).ok, false);
    assert.match(checkCourseDir('1542', root).problem, /course\.json/);

    const d3 = writeCourse(root, 1600);
    fs.rmSync(path.join(d3, 'meta.json'));
    assert.equal(checkCourseDir('1600', root).ok, false);
    assert.match(checkCourseDir('1600', root).problem, /meta\.json/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('checkCoursesIntegrity: битий курс переноситься в courses/.broken, цілі лишаються', () => {
  const root = tmpDir();
  try {
    writeCourse(root, 1508);
    writeCourse(root, 1542, { missingAsset: true });
    const rep = checkCoursesIntegrity(root);
    assert.equal(rep.checked, 2);
    assert.deepEqual(rep.ok, ['1508']);
    assert.equal(rep.broken.length, 1);
    assert.equal(rep.broken[0].courseId, '1542');
    assert.equal(rep.moved.length, 1);
    assert.equal(fs.existsSync(path.join(root, '1542')), false, 'битий курс більше не показується як робочий');
    const brokenEntries = fs.readdirSync(path.join(root, '.broken'));
    assert.equal(brokenEntries.length, 1);
    assert.ok(brokenEntries[0].startsWith('1542-'));
    // другий скан бачить лише цілий курс
    const rep2 = checkCoursesIntegrity(root);
    assert.equal(rep2.checked, 1);
    assert.equal(rep2.broken.length, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('профілі: битий profile.json переноситься в profiles/.broken, цілі лишаються', () => {
  const { checkProfilesIntegrity } = require('../src/core/courseIntegrity');
  const root = tmpDir();
  try {
    const mk = (name, rec) => { const d = path.join(root, name); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'profile.json'), JSON.stringify(rec)); };
    mk('kid', { login: 'kid', fullName: 'Учень' });
    mk('broken', { fullName: 'без логіна' });
    const rep = checkProfilesIntegrity(root);
    assert.equal(rep.checked, 2);
    assert.deepEqual(rep.ok, ['kid']);
    assert.equal(rep.broken.length, 1);
    assert.equal(rep.moved.length, 1);
    assert.equal(fs.existsSync(path.join(root, 'broken')), false);
    assert.equal(fs.readdirSync(path.join(root, '.broken')).length, 1);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
