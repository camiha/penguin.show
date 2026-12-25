// Zen Kaku Gothic New の約物を切り出し、連続した箇所と行頭を半角分詰める

import fs from "node:fs/promises";

import opentype from "opentype.js";

const SOURCE =
	"https://raw.githubusercontent.com/google/fonts/main/ofl/zenkakugothicnew";
const OUT = new URL("../src/fonts/", import.meta.url);
const FAMILY = "Zen Kaku Gothic New Yakumono";
const CLOSING = [..."、。，．」』）］｝】〕〉》"];
const OPENING = [..."「『（［｛【〔〈《"];

const download = async (name) => {
	const res = await fetch(`${SOURCE}/${name}`);
	if (!res.ok) throw new Error(`${res.status} ${res.url}`);
	return res.arrayBuffer();
};

const u16 = (...values) => values.flatMap((v) => [(v >> 8) & 0xff, v & 0xff]);
const u32 = (value) => u16(value >>> 16, value);
const tag = (name) => {
	const bytes = Buffer.from(name);
	return [bytes.readUInt16BE(0), bytes.readUInt16BE(2)];
};

// 数値は uint16、配列は子テーブルとして末尾に連結し、その位置を書き込む
const table = (...parts) => {
	const head = [];
	const body = [];
	for (const part of parts) {
		if (Array.isArray(part)) {
			head.push(...u16(parts.length * 2 + body.length));
			body.push(...part);
		} else {
			head.push(...u16(part));
		}
	}
	return [...head, ...body];
};

// opentype.js は GPOS を書き出せないため、直接組み立てる
// グリフ ID は 1〜closing が閉じ約物、closing+1〜last が始め括弧
const gpos = (closing, last, trim) => {
	const coverage = (first, end) => table(2, 1, first, end, 0);
	const classes = table(2, 2, 1, closing, 1, closing + 1, last, 2);

	// 行が前、列が後の文字（その他、閉じ約物、始め括弧）
	const pairs = [0, 0, 0, 0, trim, trim, 0, 0, trim];
	const adjacent = table(
		...[2, 0, 1],
		table(2, coverage(1, last), 4, 0, classes, classes, 3, 3, ...pairs),
	);
	const half = table(
		...[1, 0, 2],
		table(1, coverage(1, closing), 4, trim),
		table(1, coverage(closing + 1, last), 5, trim, trim),
	);

	// kern と chws は同じ lookup を指すので、両方が有効でも二重に詰まらない
	const scripts = table(
		1,
		...tag("DFLT"),
		table(table(0, 0xffff, 3, 0, 1, 2), 0),
	);
	const features = table(
		3,
		...[...tag("chws"), table(0, 1, 0)],
		...[...tag("halt"), table(0, 1, 1)],
		...[...tag("kern"), table(0, 1, 0)],
	);
	return Buffer.from(table(1, 0, scripts, features, table(2, adjacent, half)));
};

const sum32 = (buf) => {
	let sum = 0;
	for (let i = 0; i < buf.length; i += 4) sum += buf.readUInt32BE(i);
	return sum >>> 0;
};

const addTable = (sfnt, name, data) => {
	const count = sfnt.readUInt16BE(4);
	const pad = (buf) => Buffer.concat([buf, Buffer.alloc(-buf.length & 3)]);
	const padded = pad(data);
	const body = pad(sfnt.subarray(12 + count * 16));

	const entries = Array.from({ length: count }, (_, i) => {
		const entry = Buffer.from(sfnt.subarray(12 + i * 16, 28 + i * 16));
		entry.writeUInt32BE(entry.readUInt32BE(8) + 16, 8);
		return entry;
	});
	const offset = 12 + (count + 1) * 16 + body.length;
	entries.push(
		Buffer.from([
			...u16(...tag(name)),
			...u32(sum32(padded)),
			...u32(offset),
			...u32(data.length),
		]),
	);
	entries.sort(Buffer.compare);

	const power = 31 - Math.clz32(count + 1);
	const range = 16 << power;
	const header = Buffer.from([
		...sfnt.subarray(0, 4),
		...u16(count + 1, range, power, (count + 1) * 16 - range),
	]);
	const out = Buffer.concat([header, ...entries, body, padded]);

	// head.checkSumAdjustment: 0 にして求めたファイル全体の合計から計算する
	const head = entries.find(
		(entry) => entry.toString("latin1", 0, 4) === "head",
	);
	const adjustment = head.readUInt32BE(8) + 8;
	out.writeUInt32BE(0, adjustment);
	out.writeUInt32BE((0xb1b0afba - sum32(out)) >>> 0, adjustment);
	return out;
};

const [ttf, license] = await Promise.all([
	download("ZenKakuGothicNew-Regular.ttf"),
	download("OFL.txt"),
]);
const source = opentype.parse(ttf);

const font = new opentype.Font({
	familyName: FAMILY,
	styleName: "Regular",
	description:
		"Modified version of Zen Kaku Gothic New: punctuation only, with contextual and half-width spacing.",
	copyright: source.getEnglishName("copyright"),
	license: source.getEnglishName("license"),
	licenseURL: source.getEnglishName("licenseURL"),
	unitsPerEm: source.unitsPerEm,
	ascender: source.ascender,
	descender: source.descender,
	glyphs: [
		new opentype.Glyph({
			name: ".notdef",
			advanceWidth: source.unitsPerEm,
			path: new opentype.Path(),
		}),
		...[...CLOSING, ...OPENING].map((char) => {
			const { advanceWidth, path } = source.charToGlyph(char);
			const unicode = char.codePointAt(0);
			const name = `uni${unicode.toString(16).toUpperCase()}`;
			return new opentype.Glyph({ name, unicode, advanceWidth, path });
		}),
	],
});

const positioning = gpos(
	CLOSING.length,
	CLOSING.length + OPENING.length,
	-source.unitsPerEm / 2,
);

await fs.mkdir(OUT, { recursive: true });
await fs.writeFile(
	new URL("zen-kaku-gothic-new-yakumono.otf", OUT),
	addTable(Buffer.from(font.toArrayBuffer()), "GPOS", positioning),
);
await fs.writeFile(new URL("OFL.txt", OUT), Buffer.from(license));
