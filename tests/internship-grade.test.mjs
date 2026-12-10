import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeInternshipBatch, gradeInternshipLog, similarityOf } from '../server/jwxt/internship-grade.mjs';

const item = { type: 'weekly', title: '交换机上线', position: '网络工程师', company: '上海南天电脑系统有限公司' };

test('没有正文时按 60 分并明确提示补材料', () => {
  const result = gradeInternshipLog(item, '', {});
  assert.equal(result.score, 60);
  assert.match(result.comment, /60 分/);
  assert.match(result.comment, /补充实习内容/);
});

test('正文具体且分条时给出 80 分以上和可解释评语', () => {
  const content = '1. 参与 H3C S5130S 接入交换机上线，完成 VLAN、端口和链路聚合配置。\n2. 核对设备台账与标签，处理端口不通问题。\n3. 完成 20 台设备的上线核查。';
  const result = gradeInternshipLog(item, content, {});
  assert.ok(result.score >= 80 && result.score <= 98);
  assert.match(result.comment, /交换机/);
  assert.match(result.comment, /分条记录/);
  assert.ok(result.metrics.length > 0);
});

test('有材料但内容偏少时仍执行 80 分下限', () => {
  const result = gradeInternshipLog(item, '完成了本周实习任务，记录了工作过程，并与同事沟通。', {});
  assert.equal(result.score, 80);
});

test('有反思和量化结果时得分高于同类流水账', () => {
  const plain = '1. 参与交换机上线。\n2. 完成设备核查。\n3. 整理台账。';
  const reflected = '1. 参与交换机上线，完成 20 台设备配置。\n2. 处理端口不通问题，定位为 VLAN 配置错误。\n3. 反思：对变更前备份重视不够，下一步先做配置备份再实施。';
  const a = gradeInternshipLog(item, plain, {});
  const b = gradeInternshipLog(item, reflected, {});
  assert.ok(b.score > a.score);
  assert.match(b.comment, /反思/);
});

test('批量批阅会保留原始字段，并统计平均分和等级', () => {
  const items = [
    { ...item, id: '1', studentId: '001', name: '甲' },
    { ...item, id: '2', studentId: '002', name: '乙', title: '设备核查' },
  ];
  const result = gradeInternshipBatch(items, [
    '1. 参与交换机上线，完成 20 台设备配置。\n2. 处理端口故障并复盘原因。\n3. 反思：变更前应先做备份。',
    '1. 完成设备核查。\n2. 更新台账。\n3. 整理标签。',
  ]);
  assert.equal(result.total, 2);
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].studentId, '001');
  assert.ok(result.average >= 80);
  assert.equal(result.distribution['优秀'] + result.distribution['良好'] + result.distribution['中等'] + result.distribution['及格'], 2);
});

test('高度雷同的正文会被识别并扣分', () => {
  const a = '1. 参与交换机上线，完成 VLAN、端口和链路聚合配置，核对设备台账与标签。\n2. 处理端口不通问题，定位为 VLAN 配置错误并完成整改。\n3. 完成 20 台设备的上线核查，更新设备台账和线缆标签。';
  const b = a;
  assert.ok(similarityOf(a, b) > 0.8);
  const batch = gradeInternshipBatch([
    { ...item, id: '1', name: '甲' },
    { ...item, id: '2', name: '乙' },
  ], [a, b]);
  assert.ok(batch.items[0].metrics.repetition > 0.8);
  assert.ok(batch.items[0].score < gradeInternshipLog({ ...item, id: '1' }, a, {}).score);
});
