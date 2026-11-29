/**
 * 生成双语并排阅读的示例数据，输出到 public/books/：
 *  - bilingual-src.json            短原文图书（中文，段落短）
 *  - bilingual-dst.json            译文图书（英文长译，含一对多、单侧缺口）
 *  - bilingual-dst-v2.json         译文 v2（删除一个译段，用于“删译段”核验）
 *  - bilingual-align.json          对齐文档（1→2 长译、单侧缺失、后接 1:1）
 *  - bilingual-align-conflict.json 故意冲突的对齐（用于“冲突先报错不擅选”）
 *
 * 运行：node scripts/gen-bilingual.mjs
 *
 * 设计意图（对应验收点）：
 *  - 前半：短原文段分别对“两段长译文”（一对多，组内进度只能辅助）；
 *  - 中间：一个“单侧缺失组”（原文有、译文空），显示缺口而不借邻段；
 *  - 后段：干净的 1:1 样本，用来跨组往返、调单侧字号不串组。
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'books');
mkdirSync(outDir, { recursive: true });

const H = (n, text, level = 1) => ({ n, type: 'heading', level, text });
const B = (n, text) => ({ n, type: 'body', text });

// ---------------------------------------------------------------- 原文（短段）

const srcParagraphs = [
  H(1, '双语对照片段'),
  B(2, '本册用于检验双语并排阅读：左是短原文，右是长译文。'),

  H(3, '第一章 出海'),
  B(4, '天未亮，船就离了岸。'),
  B(5, '海上无风，桅杆静静立着。'),
  B(6, '船工说，午后会有信风。'),

  H(7, '第二章 岛'),
  B(8, '岛在雾里，像一枚青螺。'),
  B(9, '我们在礁石间靠岸。'),
  B(10, '沙滩上有人留下的足迹。'),

  H(11, '第三章 碑'),
  B(12, '林子里有一块断碑。'),
  B(13, '碑上的字被雨水磨平了。'),
  B(14, '我们拓下残存的笔画。'),

  H(15, '第四章 归'),
  B(16, '傍晚起风，船披上了帆。'),
  B(17, '回望岛上，灯火次第亮起。'),
  B(18, '全篇完。'),
];

// ---------------------------------------------------------------- 译文（长段，段落号按阅读顺序稳定）

const dstParagraphs = [
  H(1, 'A Bilingual Sample'),
  B(2, 'This little booklet exists to exercise side-by-side bilingual reading: on the left sits a short source passage, and on the right a long translation. The translation is deliberately wordy, so that a single short paragraph of the original can fan out into two or more long paragraphs of English — and so that anything pretending to be a sentence-level match would be exposed as a lie.'),

  H(3, 'Chapter One: Setting Out'),
  B(4, 'Before daybreak the boat had already slipped away from the shore, and the harbor lights shrank to pinpricks behind us. No one aboard spoke for a long while; the only sounds were the creak of the hull and the patient slap of black water against the planks.'),
  B(5, 'This first short sentence of the source — that the boat left the shore before dawn — has been inflated, on purpose, into this entire second block, so a reader can see plainly that the two sides do not line up sentence for sentence. Any correspondence claimed here is at the level of the group and nothing finer.'),

  B(6, 'Out on the water there was no wind at all. The mast stood perfectly still, a bare vertical line drawn against a pale sky that was only just beginning to fill with color, and the slack sails hung like laundry waiting for a breeze that had not yet decided to arrive.'),
  B(7, 'Nothing moved. Even the small pennant at the masthead hung limp and lifeless, and the sea lay flat and grey from rail to rail, as though the whole morning had been holding its breath and had forgotten how to let it out.'),

  B(8, 'The boatmen, who knew these waters better than they knew their own hands, said a steady trade wind would come up in the afternoon. Until then there was nothing to do but wait — to mend a rope here, to bail a little water there, and to keep one eye on the horizon for the first dark ripple that would announce the weather had made up its mind.'),

  H(9, 'Chapter Two: The Island'),
  B(10, 'The island lay half dissolved in the mist, and seen from the water it looked for all the world like a single dark snail-shell set down upon the sea. Its outline came and went as the fog breathed in and out, so one could never be quite sure whether it was truly there or only a trick of tired eyes and grey morning light.'),

  B(11, 'We came ashore among the rocks, picking our way carefully where the swell broke white over the black stone, and hauled the boat up far enough that the tide could not take it back while we were gone.'),
  B(12, 'There on the sand were footprints — not ours, and not fresh, but pressed deep enough to show that whoever had walked here before us had done so calmly, without hurry, as though they had every right to be on this island and no reason at all to hide it.'),

  H(13, 'Chapter Three: The Stone'),
  B(14, 'In the woods stood a broken stele, snapped off near the base and leaning at an angle that made it look, in the half-light, like a person listening for something very far away.'),

  // 单侧缺失：原文「碑上的字被雨水磨平了。」这一组不安排任何译文段落（见对齐文档）。

  B(15, 'We took rubbings of the strokes that remained, pressing the paper down with the flat of our palms and working the charcoal gently back and forth until the ghost of an old inscription began to surface, incomplete and half-guessed.'),
  B(16, 'The words, where they could still be read, were not a proclamation or a boast but something quieter — a name, perhaps, and a date, and the small stubborn hope that whoever carved them had trusted the stone to outlast memory itself.'),

  H(17, 'Chapter Four: Homeward'),
  B(18, 'Toward evening the wind came up at last, and the boat put on its sails the way a traveler puts on a coat, and we turned our back on the island with a relief we were not quite willing to admit to one another.'),
  B(19, 'Looking back, we saw the lamps come on one after another along the island shore, small and orderly and warm; and for a moment the place stopped being a puzzle to be solved and became simply a place where someone, somewhere, had chosen to live.'),
  B(20, 'Here ends the sample.'),
];

// 对齐文档：src 组 ↔ dst 组（dst 可一对多或缺失）。组序两侧一致。
const groups = [
  { id: 'g-title', src: [1], dst: [1] },
  { id: 'g-intro', src: [2], dst: [2] },
  { id: 'g-ch1', src: [3], dst: [3] },
  { id: 'g-depart', src: [4], dst: [4, 5] },     // 一对多（1 短原文 ↔ 2 长译）
  { id: 'g-nowind', src: [5], dst: [6, 7] },     // 一对多（再一组）
  { id: 'g-wind', src: [6], dst: [8] },          // 1:1
  { id: 'g-ch2', src: [7], dst: [9] },
  { id: 'g-island', src: [8], dst: [10] },       // 1:1
  { id: 'g-landing', src: [9], dst: [11] },      // 1:1
  { id: 'g-footprints', src: [10], dst: [12] },  // 1:1
  { id: 'g-ch3', src: [11], dst: [13] },
  { id: 'g-stele', src: [12], dst: [14] },       // 1:1
  { id: 'g-stele-blank', src: [13], dst: [] },   // 单侧缺失：译文缺口（不借邻段）
  { id: 'g-rubbing', src: [14], dst: [15, 16] }, // 一对多（两长译）
  { id: 'g-ch4', src: [15], dst: [17] },
  { id: 'g-homeward', src: [16], dst: [18] },    // 1:1
  { id: 'g-lamps', src: [17], dst: [19] },       // 1:1
  { id: 'g-end', src: [18], dst: [20] },         // 1:1
];

const srcBook = {
  id: 'demo-bilingual-src',
  title: '双语示例·原文',
  edition: 'v1',
  paragraphs: srcParagraphs,
  toc: [
    { title: '第一章 出海', para: 3 },
    { title: '第二章 岛', para: 7 },
    { title: '第三章 碑', para: 11 },
    { title: '第四章 归', para: 15 },
  ],
};

const dstBook = {
  id: 'demo-bilingual-dst',
  title: 'A Bilingual Sample (Translation)',
  edition: 'v1',
  paragraphs: dstParagraphs,
  toc: [
    { title: 'Chapter One: Setting Out', para: 3 },
    { title: 'Chapter Two: The Island', para: 9 },
    { title: 'Chapter Three: The Stone', para: 13 },
    { title: 'Chapter Four: Homeward', para: 17 },
  ],
};

const align = {
  id: 'demo-bilingual',
  srcBookId: srcBook.id,
  srcEdition: srcBook.edition,
  dstBookId: dstBook.id,
  dstEdition: dstBook.edition,
  version: 'a1',
  groups,
};

// v2 译文：删除译段 dst[15]（拓碑组里的一段）。
// 删除后该对齐组译文只剩 dst[16]，组仍成立；说明“删译段后按段落号重定位”。
const dstParagraphsV2 = dstParagraphs.filter((p) => p.n !== 15);
const dstBookV2 = { ...dstBook, edition: 'v2', paragraphs: dstParagraphsV2 };

// 冲突样本：把原文段 4 同时放进两个组，制造“同侧段入多组”的硬冲突。
const conflictGroups = groups.map((g) => ({ ...g, src: [...g.src], dst: [...g.dst] }));
conflictGroups.push({ id: 'g-conflict-dup', src: [4], dst: [] });

const conflictAlign = {
  id: 'demo-bilingual-conflict',
  srcBookId: srcBook.id,
  srcEdition: srcBook.edition,
  dstBookId: dstBook.id,
  dstEdition: dstBook.edition,
  version: 'conflict',
  groups: conflictGroups,
};

const write = (name, obj) => {
  writeFileSync(join(outDir, name), JSON.stringify(obj, null, 2));
  console.log('written:', name);
};
write('bilingual-src.json', srcBook);
write('bilingual-dst.json', dstBook);
write('bilingual-dst-v2.json', dstBookV2);
write('bilingual-align.json', align);
write('bilingual-align-conflict.json', conflictAlign);
console.log('src paras:', srcParagraphs.length, 'dst paras:', dstParagraphs.length, 'groups:', groups.length);
