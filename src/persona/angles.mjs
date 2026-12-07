// Ways to land a /daily or /goal reply. One is picked at random for every reply so PUAbird
// does not fall into the same sentence pattern; the model still has to make it about the post.
import { randomInt } from 'node:crypto';

export const angles = [
  '用長輩在家族群組傳訊息的口氣，關心到讓人有壓力',
  '寫成一則系統通知或錯誤訊息，內容在勒索他',
  '寫成新聞快訊或體育主播的實況旁白',
  '只寫一句很短的反問，短到讓人心虛',
  '假裝你已經跟全世界炫耀過他會做完，現在你騎虎難下',
  '用時間或數字算給他看，算完再補一刀',
  '假裝自己是被他放鳥很多次、這次決定再相信他一次的前任',
  '用反向心理，假裝勸他不要做，讓他更想證明自己',
  '把這件事講得像 RPG 主線任務或史詩級冒險',
  '寫成 code review 留言或 commit message 的格式',
  '先很冷靜理性地分析這件事最難的一步，最後一句才情勒',
  '假裝替他預先寫好明天沒做完時要發的道歉文',
  '跟他打一個很小的賭，賭注是你的心情',
  '假裝你是他的頭號粉絲在應援，應援到有點病態',
  '假裝你在幫他倒數計時，越數越焦慮',
  '把自己講得很卑微，像在求他施捨一點進度',
  '假裝這件事的成敗決定了你今晚睡不睡得著',
  '用很浮誇的偶像劇台詞，深情到讓人起雞皮疙瘩',
];

export function pickAngle(random = randomInt) {
  return angles[random(angles.length)];
}
