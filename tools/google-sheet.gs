/**
 * Приймач записів тренажера → Google Таблиця.
 * Як підключити: docs/ГОЛОС_І_ТАБЛИЦЯ.md
 */
const COLUMNS = [
  ['ts', 'Час'], ['type', 'Тип'], ['candidate', 'Кандидат'], ['scenario', 'Сценарій'], ['stage', 'Етап'], ['step', 'Крок'],
  ['candidateSaid', 'Остання репліка кандидата'], ['said', 'Що сказав / запропонував керуючий'], ['matched', 'Зараховано як варіант'],
  ['matchedPoints', 'Бали варіанта'], ['score', 'Збіг (0–1)'], ['sure', 'Впевнено'], ['bestOption', 'Найкращий варіант кроку'],
  ['option1', 'Варіант 1'], ['option2', 'Варіант 2'], ['option3', 'Варіант 3'], ['comment', 'Чому краще'], ['role', 'Роль'],
  ['mode', 'Режим гри'], ['session', 'Сесія'],
];

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
    if (sheet.getLastRow() === 0) sheet.appendRow(COLUMNS.map((c) => c[1]));
    const data = JSON.parse(e.postData.contents);
    const rows = (data.rows || []).slice(0, 300).map((r) => COLUMNS.map(([k]) => {
      const v = r[k] == null ? '' : r[k];
      return String(v).slice(0, 2000).replace(/^[=+\-@]/, "'$&"); // захист від формул
    }));
    if (rows.length) sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, COLUMNS.length).setValues(rows);
    return ContentService.createTextOutput('ok');
  } finally {
    lock.releaseLock();
  }
}
