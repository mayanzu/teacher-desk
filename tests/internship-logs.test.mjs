import test from 'node:test';
import assert from 'node:assert/strict';
import { htmlToText, parseCallArgs, parseRows } from '../server/jwxt/internship-logs.mjs';

test('解析原版周总结表格的隐藏字段和评阅状态', () => {
  const html = `
    <table><tbody>
      <tr id='tr0'>
        <td id='tr0_xh' name='xh'>2301010558</td>
        <td id='tr0_xm' name='xm'>姚顺轩</td>
        <td id='tr0_hidKey' name='hidKey'>99184179489620608031761</td>
        <td id='tr0_qymc' name='qymc'>上海南天电脑系统有限公司</td>
        <td id='tr0_gwmc' name='gwmc'>网络工程师</td>
        <td id='tr0_zbbt' name='zbbt'>交换机变更初次体验</td>
        <td id='tr0_tjsj' name='tjsj'>2026-11-17</td>
        <td id='tr0_sfpy' name='sfpy'>未评阅</td>
      </tr>
    </tbody></table>`;
  const rows = parseRows(html);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].xh, '2301010558');
  assert.equal(rows[0].hidKey, '99184179489620608031761');
  assert.equal(rows[0].zbbt, '交换机变更初次体验');
  assert.equal(rows[0].sfpy, '未评阅');
});

test('解析月总结 onclick 参数时不会截断标题里的逗号', () => {
  const action = "parent.viewMonthlySummary('27765179489587783945608','2301010558', '姚顺轩','2026-08','交换机初始化配置的学习,第二阶段', '%25E5%25AD%25A6','','', '90')";
  const args = parseCallArgs(action);
  assert.equal(args[0], '27765179489587783945608');
  assert.equal(args[4], '交换机初始化配置的学习,第二阶段');
  assert.equal(args.at(-1), '90');
});

test('把原版富文本正文转成可读纯文本', () => {
  const text = htmlToText('<p>1. 学习交换机开局</p><p>2. 参与设备核查<br>完成台账更新</p>');
  assert.match(text, /1\. 学习交换机开局/);
  assert.match(text, /2\. 参与设备核查\n完成台账更新/);
});
