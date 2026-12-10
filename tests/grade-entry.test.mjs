import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEntryList, parseEntryGrid, buildEntryPayload, saveGradeEntry } from '../server/jwxt/grade-entry.mjs';

const LIST_HTML = `
<table id='keywords'><tbody>
<tr class='O'>
  <td>[CS101] 数据结构</td><td>3.0</td><td>48</td><td>B001</td>
  <td>2024计算机1班</td><td>2024计算机1班</td><td>张老师</td>
  <td>专业课/必修课</td><td></td><td>考试</td><td>百分制</td><td>40</td><td>0/0</td><td></td>
  <td>张老师</td>
  <td><a onclick="parent.doInput(this,'C001','数据结构','B001','综合成绩(百分制)=平时(50%)+期末(50%)','','','50','0','50','0','T001','','','','','','','','')">录入</a>
      <a onclick="parent.showInputTime(this,'202501C001')">查看录入时间</a></td>
  <td>K1</td>
</tr>
<tr class='E'>
  <td>[CS102] 操作系统</td><td>2.0</td><td>32</td><td>B002</td>
  <td>2024计算机2班</td><td>2024计算机2班</td><td>李老师</td>
  <td>专业课/必修课</td><td></td><td>考查</td><td>五级制</td><td>41</td><td>41/0</td><td></td>
  <td>李老师</td><td>已提交</td><td>K2</td>
</tr>
</tbody></table>`;

const GRID_HTML = `
<table><thead><tr class='H'><td id='head_yhxh'>学号</td></tr></thead>
<tbody id="sdTable_tbody">
<tr class='O'>
  <td>1</td>
  <td id='tr0_xzbj' name='xzbj'>2024计算机1班</td>
  <td id='tr0_yhxh' name='yhxh'>2024000001</td>
  <td id='tr0_xm' name='xm'>测试甲</td>
  <td id='tr0_xb' name='xb'>男</td>
  <td id='tr0_xdxzmc' name='xdxzmc'>初修</td>
  <td id='tr0_pscj' name='pscj'><input value='80' /></td>
  <td id='tr0_zkcj' name='zkcj'></td>
  <td id='tr0_mkcj' name='mkcj'><input value='90' /></td>
  <td id='tr0_jncj' name='jncj'></td>
  <td id='tr0_zhcj' name='zhcj'></td>
  <td id='tr0_bz' name='bz'><select><option value=''></option><option value='02,0,0,,0'>缺考</option><option value='03,,0,,0'>缓考</option></select></td>
  <td id='tr0_bz1' name='bz1'><input value='' /></td>
  <td id='tr0_pscjbfb' name='pscjbfb' style='display:none;'>50</td>
  <td id='tr0_qzcjbfb' name='qzcjbfb' style='display:none;'></td>
  <td id='tr0_qmcjbfb' name='qmcjbfb' style='display:none;'>50</td>
  <td id='tr0_jncjbfb' name='jncjbfb' style='display:none;'></td>
  <td id='tr0_pscjbxxs' name='pscjbxxs' style='display:none;'>01</td>
  <td id='tr0_qzcjbxxs' name='qzcjbxxs' style='display:none;'></td>
  <td id='tr0_qmcjbxxs' name='qmcjbxxs' style='display:none;'>01</td>
  <td id='tr0_jncjbxxs' name='jncjbxxs' style='display:none;'></td>
  <td id='tr0_zhcjbxxs' name='zhcjbxxs' style='display:none;'>02</td>
  <td id='tr0_pscjsfkl' name='pscjsfkl' style='display:none;'>1</td>
  <td id='tr0_qzcjsfkl' name='qzcjsfkl' style='display:none;'>1</td>
  <td id='tr0_qmcjsfkl' name='qmcjsfkl' style='display:none;'>1</td>
  <td id='tr0_jncjsfkl' name='jncjsfkl' style='display:none;'>1</td>
  <td id='tr0_zhcjsfkl' name='zhcjsfkl' style='display:none;'>1</td>
  <td id='tr0_sfjlzhcj' name='sfjlzhcj' style='display:none;'>0</td>
  <td id='tr0_xh' name='xh' style='display:none;'>2025000001</td>
  <td id='tr0_kcdm' name='kcdm' style='display:none;'>C001</td>
  <td id='tr0_xf' name='xf' style='display:none;'>3</td>
  <td id='tr0_xdxz' name='xdxz' style='display:none;'>01</td>
  <td id='tr0_hidKey' name='hidKey' style='display:none;'>0000</td>
  <td id='tr0_hidKey1' name='hidKey1' style='display:none;'>0000</td>
</tr>
<tr class='E'>
  <td>2</td>
  <td id='tr1_xzbj' name='xzbj'>2024计算机1班</td>
  <td id='tr1_yhxh' name='yhxh'>2024000002</td>
  <td id='tr1_xm' name='xm'>测试乙</td>
  <td id='tr1_xb' name='xb'>女</td>
  <td id='tr1_xdxzmc' name='xdxzmc'>重修</td>
  <td id='tr1_pscj' name='pscj'><input value='' /></td>
  <td id='tr1_zkcj' name='zkcj'></td>
  <td id='tr1_mkcj' name='mkcj'><input value='' /></td>
  <td id='tr1_jncj' name='jncj'></td>
  <td id='tr1_zhcj' name='zhcj'>0</td>
  <td id='tr1_bz' name='bz'><select><option value='02,0,0,,0' selected>缺考</option></select></td>
  <td id='tr1_bz1' name='bz1'><input value='' /></td>
  <td id='tr1_pscjbfb' name='pscjbfb' style='display:none;'>50</td>
  <td id='tr1_qmcjbfb' name='qmcjbfb' style='display:none;'>50</td>
  <td id='tr1_pscjbxxs' name='pscjbxxs' style='display:none;'>01</td>
  <td id='tr1_qmcjbxxs' name='qmcjbxxs' style='display:none;'>01</td>
  <td id='tr1_zhcjbxxs' name='zhcjbxxs' style='display:none;'>02</td>
  <td id='tr1_pscjsfkl' name='pscjsfkl' style='display:none;'>1</td>
  <td id='tr1_qmcjsfkl' name='qmcjsfkl' style='display:none;'>1</td>
  <td id='tr1_zhcjsfkl' name='zhcjsfkl' style='display:none;'>1</td>
  <td id='tr1_sfjlzhcj' name='sfjlzhcj' style='display:none;'>0</td>
  <td id='tr1_xh' name='xh' style='display:none;'>2025000002</td>
  <td id='tr1_kcdm' name='kcdm' style='display:none;'>C001</td>
  <td id='tr1_xf' name='xf' style='display:none;'>3</td>
  <td id='tr1_hidKey' name='hidKey' style='display:none;'>0000</td>
  <td id='tr1_hidKey1' name='hidKey1' style='display:none;'>0000</td>
</tr>
</tbody></table>`;

const ITEM = {
  kcdm: 'C001-01',
  courseName: '数据结构',
  skbjdm: 'B001',
  editable: true,
  params: {
    kcdm: 'C001', bxxs: '', thyy: '', zhdxcjbz: '',
    pscjbfb: '50', qzcjbfb: '0', qmcjbfb: '50', jncjbfb: '0',
    dyrkjs: 'T001', derkjs: '', dsrkjs: '', dsirkjs: '', jnlb: '',
  },
};

test('成绩录入列表：解析课程、统计已提交/暂存人数，并区分是否可录入', () => {
  const items = parseEntryList(LIST_HTML);
  assert.equal(items.length, 2);
  assert.equal(items[0].kcdm, 'CS101');
  assert.equal(items[0].courseName, '数据结构');
  assert.equal(items[0].credit, '3.0');
  assert.equal(items[0].skbjdm, 'B001');
  assert.equal(items[0].students, 40);
  assert.deepEqual([items[0].submittedCount, items[0].tempCount], [0, 0]);
  assert.equal(items[0].editable, true);
  assert.equal(items[0].params.kcdm, 'C001');
  assert.equal(items[0].params.pscjbfb, '50');
  assert.equal(items[0].timeKey, '202501C001');

  assert.equal(items[1].kcdm, 'CS102');
  assert.equal(items[1].submittedCount, 41);
  assert.equal(items[1].editable, false);
  assert.equal(items[1].params, null);
});

test('成绩录入学生表：解析可见成绩、备注和隐藏保存字段；隐藏字段不进 JSON', () => {
  const parsed = parseEntryGrid(GRID_HTML);
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.columns.pscj.visible, true);
  assert.equal(parsed.columns.pscj.percent, 50);
  assert.equal(parsed.columns.zkcj.visible, false);
  assert.equal(parsed.columns.mkcj.visible, true);
  assert.equal(parsed.columns.zhcj.format, '02');

  assert.equal(parsed.items[0].studentId, '2024000001');
  assert.equal(parsed.items[0].name, '测试甲');
  assert.equal(parsed.items[0].pscj, '80');
  assert.equal(parsed.items[0].mkcj, '90');
  assert.equal(parsed.items[0].zhcj, '');
  assert.equal(parsed.items[0].bz, '');

  assert.equal(parsed.items[1].bz, '02,0,0,,0');
  assert.equal(parsed.items[1].zhcj, '不及格L');
  assert.equal(parsed.items[0].hidden.xh, '2025000001');
  assert.equal(JSON.stringify(parsed.items[0]).includes('2025000001'), false);
});

test('暂存载荷：综合成绩按百分比计算，五级制保存代表分；提交时带上全部学生', () => {
  const parsed = parseEntryGrid(GRID_HTML);
  const rows = parsed.items.map((item) => ({ ...item, ...item.hidden }));
  rows[0].pscj = '80';
  rows[0].mkcj = '90';
  rows[1].pscj = '50';
  rows[1].mkcj = '50';
  rows[1].bz = '';

  const save = buildEntryPayload('2025,0', ITEM, rows, 'save', parsed.columns);
  assert.equal(save.hidOption, 'Save');
  assert.equal(save.hd, '1');
  assert.equal(save.kc, 'C001');
  assert.equal(save.xn, '2025');
  assert.equal(save.totalcount, '2');
  assert.deepEqual(save.zhcj, '85.02|45.02|');
  assert.deepEqual(save.pscj, '80|50|');
  assert.deepEqual(save.cjyxbj, '1|1|');
  assert.deepEqual(save.hidKey, '0000|0000|');
  assert.equal(save.tjbj, '0');
  assert.equal(save.cjxgbz, '0');
  assert.equal(save.pxfs, 'axh');

  const submit = buildEntryPayload('2025,0', ITEM, rows, 'submit', parsed.columns);
  assert.equal(submit.hidOption, 'Submit');
  assert.equal(submit.hd, '0');
  assert.equal(submit.totalcount, '2');

  const blank = { ...rows[1], pscj: '', mkcj: '', bz: '' };
  const partial = buildEntryPayload('2025,0', ITEM, [rows[0], blank], 'save', parsed.columns);
  assert.equal(partial.totalcount, '2');
  assert.equal(partial.pscj, '80||');
  assert.equal(partial.cjyxbj, '1|0|');
  assert.equal(partial.tjbj, '1');
});

test('提交校验：未填成绩的学生在调用上游前被拦下', async () => {
  const blankGrid = GRID_HTML.replace("<option value='02,0,0,,0' selected>缺考</option>", "<option value='02,0,0,,0'>缺考</option>");
  const session = mockSession(blankGrid);
  const rows = [{ studentId: '2024000001', pscj: '80', mkcj: '90', bz: '' }];
  await assert.rejects(
    saveGradeEntry(session, '2025,0', ITEM, rows, 'submit'),
    /还有 1 名学生未填成绩或备注/,
  );
  assert.equal(session.paths.save(), 0);
});

test('越界成绩在调用上游前被拦下', async () => {
  const session = mockSession();
  await assert.rejects(
    saveGradeEntry(session, '2025,0', ITEM, [{ studentId: '2024000001', pscj: '101', mkcj: '90', bz: '' }], 'save'),
    /不在 0–100 范围内/,
  );
  assert.equal(session.paths.save(), 0);
});

test('保存预览不写教务；确认提交后才请求 InputScoreBySKBJAction.do 并解析回调', async () => {
  const session = mockSession();
  const rows = [
    { studentId: '2024000001', pscj: '80', mkcj: '90', bz: '', bz1: '' },
    { studentId: '2024000002', pscj: '50', mkcj: '50', bz: '', bz1: '' },
  ];
  const preview = await saveGradeEntry(session, '2025,0', ITEM, rows, 'save', { preview: true });
  assert.equal(preview.preview, true);
  assert.equal(session.paths.save(), 0);
  assert.deepEqual(preview.payload.zhcj, '85.02|45.02|');

  const result = await saveGradeEntry(session, '2025,0', ITEM, rows, 'submit');
  assert.equal(result.status, 200);
  assert.equal(result.message, '操作成功!');
  assert.equal(session.paths.save(), 1);
  const saveCall = session.calls.text.find((call) => call.path.includes('InputScoreBySKBJAction.do'));
  assert.ok(String(saveCall.init.body).includes('hidOption=Submit'));
  assert.ok(String(saveCall.init.body).includes('zhcj=85.02%7C45.02%7C'));
});

function mockSession(gridHtml = GRID_HTML) {
  const calls = { text: [] };
  return {
    base: 'https://grade-entry.test',
    resolve: (path) => path,
    calls,
    paths: { save: () => calls.text.filter((call) => call.path.includes('InputScoreBySKBJAction.do')).length },
    async text(path, init) {
      calls.text.push({ path, init });
      if (path.includes('InputScoreBySKBJAction.do')) {
        return { status: 200, text: '<script>parent._callBack("{\\"status\\":\\"200\\",\\"message\\":\\"操作成功!\\"}")</script>' };
      }
      return { status: 200, text: gridHtml };
    },
  };
}
