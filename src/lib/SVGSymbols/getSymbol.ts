// ─── Where the SVGs are served from ──────────────────────────────────────────
// The SVGs live in `public/symbols` and are fetched on demand, so they add nothing to the bundle.
// Apps using this library always fetch the ABC-hosted copy, so they need no set-up. Only this
// repo's Storybook reads the local folder, so unreleased artwork can be previewed.

/** Where the uploaded copy of `public/symbols` lives. No trailing slash. */
export const HOSTED_SYMBOLS_BASE_URL =
	'https://www.abc.net.au/res/sites/news-projects/abcnewscomponents-dataviz/0.0.9/symbols';

/**
 * Set to `true` by `.storybook/main.ts` (Vite `define`). It isn't defined anywhere else, so the
 * published package, and the apps that bundle it, never see it. We can't use a "dev mode" flag
 * here: that is also true while an app using this library runs its own dev server.
 */
declare const __LOCAL_SYMBOLS__: boolean | undefined;

const SYMBOLS_BASE_URL =
	typeof __LOCAL_SYMBOLS__ !== 'undefined' && __LOCAL_SYMBOLS__
		? '/symbols'
		: HOSTED_SYMBOLS_BASE_URL;

const SOURCE_COLOUR = '#1E5AEB';
const SOURCE_STROKE = '"white"';

// Nominal pixel width of each size variant (Size=1 … Size=4).
const SIZES = { 1: 10, 2: 15, 3: 19, 4: 23 } as const;

type SizeKey = keyof typeof SIZES;

const STROKE_BY_SCHEME = { light: 'white', dark: 'black' } as const;

const SHAPE_SELECTOR = 'path, circle, ellipse, rect, line, polyline, polygon';

/** Raw SVG strings already requested, keyed by file name, so a symbol used many times loads once. */
const loading = new Map<string, Promise<string>>();

const loadSource = (fileName: string) => {
	const existing = loading.get(fileName);
	if (existing) return existing;
	const source = fetch(`${SYMBOLS_BASE_URL}/${encodeURIComponent(fileName)}`).then((response) => {
		if (!response.ok) throw new Error(`Symbol not found: ${fileName} (${response.status})`);
		return response.text();
	});
	loading.set(fileName, source);
	// A failed load (e.g. offline) shouldn't stick: let the next call retry.
	source.catch(() => loading.delete(fileName));
	return source;
};

// Position in this list is the file number (0–19).
export const SYMBOL_NAMES = [
	'square',
	'circle',
	'torus',
	'triangleb',
	'trianglea',
	'arrow',
	'diamond',
	'hexagona',
	'hexagonb',
	'pin',
	'number0',
	'number1',
	'number2',
	'number3',
	'number4',
	'number5',
	'number6',
	'number7',
	'number8',
	'number9'
] as const;

export type SymbolName = (typeof SYMBOL_NAMES)[number];

interface PointerArtwork {
	/** viewBox height of each size file (Size=1 … Size=4). */
	heights: readonly number[];
	/** stroke-width of the widest (outer) outline in the file. */
	outlineStrokeWidth: number;
}

/**
 * The symbols that point down. The tip is at the bottom of the artwork, just inside the white
 * outline. Re-check these if the artwork changes. Symbols not listed here are centred.
 */
const POINTERS: Partial<Record<SymbolName, Record<'fill' | 'stroke', PointerArtwork>>> = {
	pin: {
		fill: { heights: [16, 19, 24, 29], outlineStrokeWidth: 1 },
		stroke: { heights: [15, 18, 23, 29], outlineStrokeWidth: 4 }
	},
	arrow: {
		fill: { heights: [15, 19, 27, 33], outlineStrokeWidth: 4 },
		stroke: { heights: [14, 18, 26, 32], outlineStrokeWidth: 4 }
	}
};

/**
 * The white outline below the tip, in viewBox units. It really ranges from about 1 to 3.5 (wider
 * under a sharp point and on the stroke variants), but a fixed value is within a pixel or two.
 */
const OUTLINE_WIDTH = 1;

export interface GetSymbolOptions {
	/** Symbol name, e.g. 'circle'. */
	name: SymbolName;
	/** Filled or stroked. */
	variant?: 'fill' | 'stroke';
	/** Rendered width in CSS px. The closest size file is used as the starting point. */
	width?: number;
	/** Light draws the outline in white, dark draws it in black. */
	scheme?: 'light' | 'dark';
	/** Any CSS colour or hex code. */
	colour?: string;
	/**
	 * Set when the SVG will be rasterised (e.g. for `map.addImage`). The output is `width` ×
	 * `pixelRatio` pixels and the strokes are `pixelRatio` times thicker, so they stay the same
	 * CSS width. Pass the same value to `addImage`'s `pixelRatio`.
	 */
	pixelRatio?: number;
}

const closestSize = (width: number) =>
	(Object.keys(SIZES).map(Number) as SizeKey[]).reduce((best, size) =>
		Math.abs(SIZES[size] - width) < Math.abs(SIZES[best] - width) ? size : best
	);

/**
 * The file names are kept as exported from Figma ('Size=3, Style=Fill-1.svg') so a new export can
 * be dropped straight into public/symbols. Index 0 is the unnumbered "Fill" / "Stroke" file;
 * 1–19 are "Fill-1" … "Fill-19".
 */
const symbolFileName = (index: number, variant: 'fill' | 'stroke', size: SizeKey) => {
	const style = variant === 'fill' ? 'Fill' : 'Stroke';
	return `Size=${size}, Style=${style}${index ? `-${index}` : ''}.svg`;
};

/**
 * Extra viewBox space, in viewBox units on every side, so the outline isn't clipped at the edge.
 *
 * The Figma exports put the outer edge of the outline exactly on the viewBox edge. That's fine at
 * 1:1, but `getSymbol` usually draws the artwork smaller than its viewBox (`width` is below the
 * viewBox size, and tall pointers shrink to fit their height). With non-scaling-stroke the shapes
 * shrink but the outline keeps its full width, so its outer half spills past the edge.
 *
 * At scale s (px per unit) the shape's edge sits (pad + half) × s px in from the edge, and the
 * outline reaches `half` px out from it. Solving (pad + half) × s ≥ half, with
 * s = width / (viewBoxSize + 2 × pad), gives the formula below. pixelRatio cancels out, since it
 * multiplies both the output size and the stroke.
 */
export const outlinePadding = ({
	outlineStrokeWidth,
	viewBoxSize,
	width
}: {
	/** stroke-width of the widest outline, in viewBox units. */
	outlineStrokeWidth: number;
	/** The larger of the viewBox width and height. */
	viewBoxSize: number;
	/** Rendered width in CSS px. */
	width: number;
}) => {
	const half = outlineStrokeWidth / 2;
	// Below this the outline alone is wider than the symbol, so no padding can make it fit.
	const roomForShape = width - outlineStrokeWidth;
	if (roomForShape <= 0) return 0;
	return Math.max(0, (half * (viewBoxSize - width)) / roomForShape);
};

/**
 * Where a symbol points, as fractions (0 to 1) of the square image `getSymbol` returns, from its
 * top left. A circle is `{ x: 0.5, y: 0.5 }`. The pin and arrow point down, so their tip is near
 * the bottom. Use it to put the tip, not the middle, on a map coordinate. It uses the same size
 * file `getSymbol` would for `width`.
 */
export function getSymbolAnchor({
	name,
	variant = 'fill',
	width = 16
}: Pick<GetSymbolOptions, 'name' | 'variant' | 'width'>): { x: number; y: number } {
	const pointer = POINTERS[name]?.[variant];
	const height = pointer?.heights[closestSize(width) - 1];
	if (!pointer || !height) return { x: 0.5, y: 0.5 };

	// Pointing symbols are taller than wide, so the padded viewBox fills the square's height. The
	// tip sits one outline width above the bottom of the artwork, which is `pad` above the bottom
	// of the square. This must use the same padding `getSymbol` adds.
	const pad = outlinePadding({
		outlineStrokeWidth: pointer.outlineStrokeWidth,
		viewBoxSize: height,
		width
	});
	return { x: 0.5, y: (pad + height - OUTLINE_WIDTH) / (height + 2 * pad) };
}

/**
 * Get a symbol as an SVG string. Async because each symbol's artwork is fetched from
 * SYMBOLS_BASE_URL the first time it is asked for.
 */
export async function getSymbol({
	name,
	variant = 'fill',
	width = 16,
	scheme = 'light',
	colour = SOURCE_COLOUR,
	pixelRatio
}: GetSymbolOptions): Promise<string> {
	const index = SYMBOL_NAMES.indexOf(name);
	if (index === -1) throw new Error(`Unknown symbol: ${name}`);

	const source = await loadSource(symbolFileName(index, variant, closestSize(width)));

	// Recolour first, as plain strings, then parse for the sizing.
	// The outline goes first: if the colour went first, a `colour` of 'white' would match the
	// outline placeholder and turn black too. The outline is only ever white or black, so it can't
	// match SOURCE_COLOUR.
	const recoloured = source
		.replaceAll(SOURCE_STROKE, `"${STROKE_BY_SCHEME[scheme]}"`)
		.replaceAll(SOURCE_COLOUR, colour);
	const svg = new DOMParser().parseFromString(recoloured, 'image/svg+xml').documentElement;

	// The shapes scale to any `width`, but strokes must keep their drawn weight in CSS px.
	// non-scaling-stroke measures a stroke in output pixels, so multiplying each stroke by
	// pixelRatio makes a 1px line 2 device pixels at 2x, whatever the symbol size.
	const scale = pixelRatio ?? 1;
	svg.setAttribute('width', String(Math.round(width * scale)));
	svg.setAttribute('height', String(Math.round(width * scale)));

	// vector-effect and stroke-width aren't inherited, so they're set on each shape element.
	// Returns each stroke's drawn width, so the widest outline can be padded for below.
	const drawnStrokeWidths = [...svg.querySelectorAll(SHAPE_SELECTOR)].flatMap((shape) => {
		shape.setAttribute('vector-effect', 'non-scaling-stroke');
		if (!shape.hasAttribute('stroke')) return [];
		// An SVG stroke with no stroke-width is 1 unit wide.
		const drawnWidth = Number(shape.getAttribute('stroke-width') ?? 1);
		shape.setAttribute('stroke-width', String(drawnWidth * scale));
		return [drawnWidth];
	});

	// ─── Room for the outline ───────────────────────────────────────────────────
	// Grow the viewBox on every side so the outline isn't clipped. See outlinePadding.
	const [minX = 0, minY = 0, viewBoxWidth = width, viewBoxHeight = width] = (
		svg.getAttribute('viewBox') ?? ''
	)
		.split(/[\s,]+/)
		.filter(Boolean)
		.map(Number);
	const pad = outlinePadding({
		outlineStrokeWidth: Math.max(0, ...drawnStrokeWidths),
		viewBoxSize: Math.max(viewBoxWidth, viewBoxHeight),
		width
	});
	if (pad > 0) {
		svg.setAttribute(
			'viewBox',
			[minX - pad, minY - pad, viewBoxWidth + 2 * pad, viewBoxHeight + 2 * pad].join(' ')
		);
	}

	return new XMLSerializer().serializeToString(svg);
}
