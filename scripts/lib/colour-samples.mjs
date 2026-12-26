// A plan of the pipes of a floor in colours: each room filled by what it is
// for, each pipe drawn by what is in it. The change marks have to be told
// apart on every one of them. The second page is black only.
//
// What changed: 給水 40A → 50A, 給湯 25A → 32A, ガス 25A → 32A, 消火 50A → 65A;
// CH=2,500 → CH=2,700 in the kitchen, CH=3,200 → CH=3,500 in the machine room;
// 洗面室 → 洗浄室; two branches and a fitting taken out, two branches and a
// fitting put in, one fitting moved, one branch longer; the fill of the store
// room; and one text that is red and was black. On the second page one number.
import { A3, Content } from './pdf-writer.mjs';

const FILLS = { yellow: [1, 0.95, 0.45], sky: [0.7, 0.87, 1], pink: [1, 0.76, 0.8], green: [0.75, 0.93, 0.72], orange: [1, 0.8, 0.5], blue: [0.2, 0.55, 0.9] };
const PENS = { red: [0.9, 0, 0], blue: [0, 0.2, 0.95], cyan: [0, 0.8, 0.95], yellow: [0.95, 0.85, 0], green: [0, 0.65, 0.2], magenta: [0.9, 0, 0.85], black: [0, 0, 0] };

/** Where the walls are: across and up. */
const X = [90, 330, 560, 790, 1090];
const Y = [130, 330, 420, 640];

function plan(revised) {
  const c = new Content();
  const either = (before, after) => (revised ? after : before);

  const room = (i, j, colour, across = 1) => c.mask(X[i], Y[j], X[i + across] - X[i], Y[j + 1] - Y[j], FILLS[colour]);
  room(0, 0, 'sky');
  room(1, 0, 'pink');
  room(2, 0, either('orange', 'green'));
  room(3, 0, 'blue');
  room(0, 1, 'yellow', 4);
  room(0, 2, 'green');
  room(1, 2, 'orange');
  room(2, 2, 'sky');
  room(3, 2, 'pink');

  c.strokeColor(...PENS.black).lineWidth(2.4);
  for (const y of Y) c.line(X[0], y, X[4], y);
  for (const x of [X[0], X[4]]) c.line(x, Y[0], x, Y[3]);
  for (const x of X.slice(1, 4)) c.line(x, Y[0], x, Y[1]).line(x, Y[2], x, Y[3]);

  c.lineWidth(1.6);
  const pipe = (pen, ...points) => {
    c.strokeColor(...PENS[pen]);
    for (let k = 0; k + 1 < points.length; k++) c.line(...points[k], ...points[k + 1]);
  };
  const mains = { blue: 400, red: 385, green: 370, yellow: 355, magenta: 343 };
  for (const [pen, y] of Object.entries(mains)) pipe(pen, [100, y], [1080, y]);
  pipe('blue', [180, 400], [180, 560]);
  pipe('red', [200, 385], [200, 540], [260, 540]);
  pipe('blue', [420, 400], [420, 580]);
  pipe('cyan', [640, 400], [640, 590]);
  pipe('yellow', [860, 355], [860, 560]);
  pipe('green', [180, 370], [180, 200]);
  pipe('yellow', [430, 355], [430, either(220, 180)]);
  pipe('cyan', [640, 370], [640, 190]);
  pipe('yellow', [1000, 355], [1000, 200]);
  if (revised) {
    pipe('blue', [700, 400], [700, 540], [750, 540]);
    pipe('red', [980, 385], [980, 590]);
  } else {
    pipe('red', [440, 385], [440, 560], [510, 560]);
    pipe('blue', [900, 400], [900, 200]);
  }

  const fitting = (pen, x, y) => {
    c.strokeColor(...PENS[pen]);
    c.rect(x - 9, y - 9, 18, 18).line(x - 9, y - 9, x + 9, y + 9).line(x - 9, y + 9, x + 9, y - 9);
  };
  fitting('red', 270, 540);
  fitting('red', 520, 560);
  fitting('blue', 760, 540);
  fitting('red', either(960, 1040), 250);
  if (revised) fitting('red', 150, 250);
  else fitting('green', 740, 250);

  const write = (x, y, size, text, pen = 'black') => c.raw(`q ${PENS[pen].join(' ')} rg`).text(x, y, size, text).raw('Q');
  write(230, 600, 15, '厨房');
  write(230, 580, 11, either('CH=2,500', 'CH=2,700'));
  write(460, 600, 15, 'パントリー');
  write(690, 600, 15, either('洗面室', '洗浄室'));
  write(690, 580, 11, 'CH=2,400');
  write(900, 600, 15, '職員休憩室');
  write(900, 580, 11, 'CH=2,500');
  write(100, 300, 15, '男子便所');
  write(350, 300, 15, '女子便所');
  write(580, 300, 15, '倉庫');
  write(810, 300, 15, '機械室');
  write(810, 280, 11, either('CH=3,200', 'CH=3,500'));
  write(250, 404, 9, either('給水 40A', '給水 50A'), 'blue');
  write(520, 389, 9, either('給湯 25A', '給湯 32A'), 'red');
  write(760, 374, 9, '排水 100A', 'green');
  write(560, 359, 9, either('ガス 25A', 'ガス 32A'), 'yellow');
  write(330, 346, 9, either('消火 50A', '消火 65A'), 'magenta');
  write(350, 160, 11, 'EF-3 点検口 450角', either('black', 'red'));
  write(90, 700, 22, '1階 給排水衛生設備図（色分け）');
  write(950, 90, 12, 'S=1/100   M-12');
  return { ...A3, content: c };
}

function section(revised) {
  const c = new Content();
  c.lineWidth(1.4).rect(200, 200, 600, 300).line(200, 350, 800, 350);
  c.text(230, 420, 14, '機械室 断面図').text(230, 260, 14, revised ? '配管 H=2,600' : '配管 H=2,400');
  c.text(90, 700, 22, '1階 機械室断面図').text(950, 90, 12, 'S=1/50   M-13');
  return { ...A3, content: c };
}

export const colourPair = () => ({ old: [plan(false), section(false)], new: [plan(true), section(true)] });
