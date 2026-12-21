import type { ToolId } from './paint';

export type ToolMeta = {
  id: ToolId;
  label: string;
  shortcut: string;
  group: 'navigate' | 'paint' | 'shapes' | 'color';
  description: string;
  defaultSize?: number;
  minSize?: number;
  maxSize?: number;
};

export const TOOLS: readonly ToolMeta[] = [
  {
    id: 'select',
    label: 'Select',
    shortcut: 'V',
    group: 'navigate',
    description: 'Marquee a part of the canvas, then drag inside it to move those pixels.',
  },
  {
    id: 'hand',
    label: 'Pan',
    shortcut: 'H',
    group: 'navigate',
    description: 'Drag to move around the workspace. Space + drag does this from any tool.',
  },
  {
    id: 'pencil',
    label: 'Pencil',
    shortcut: 'P',
    group: 'paint',
    description: 'A crisp, narrow line for details and lettering.',
    defaultSize: 2,
    minSize: 1,
    maxSize: 24,
  },
  {
    id: 'brush',
    label: 'Brush',
    shortcut: 'B',
    group: 'paint',
    description: 'A round painted stroke that follows your hand.',
    defaultSize: 16,
    minSize: 1,
    maxSize: 96,
  },
  {
    id: 'eraser',
    label: 'Eraser',
    shortcut: 'E',
    group: 'paint',
    description: 'Paints back the canvas background — white or transparency.',
    defaultSize: 24,
    minSize: 1,
    maxSize: 96,
  },
  {
    id: 'text',
    label: 'Text',
    shortcut: 'T',
    group: 'paint',
    description: 'Click the canvas to type. Choose a font, size, and style in the inspector.',
    defaultSize: 32,
    minSize: 10,
    maxSize: 120,
  },
  {
    id: 'line',
    label: 'Line',
    shortcut: 'L',
    group: 'shapes',
    description: 'A straight line between two points.',
    defaultSize: 4,
    minSize: 1,
    maxSize: 32,
  },
  {
    id: 'rect',
    label: 'Rectangle',
    shortcut: 'R',
    group: 'shapes',
    description: 'Drag out a rectangle. Switch between outline and filled in the inspector.',
    defaultSize: 4,
    minSize: 1,
    maxSize: 32,
  },
  {
    id: 'ellipse',
    label: 'Ellipse',
    shortcut: 'O',
    group: 'shapes',
    description: 'Drag out an ellipse. Switch between outline and filled in the inspector.',
    defaultSize: 4,
    minSize: 1,
    maxSize: 32,
  },
  {
    id: 'fill',
    label: 'Fill',
    shortcut: 'G',
    group: 'color',
    description: 'Flood-fill a connected area with the current color.',
  },
  {
    id: 'eyedropper',
    label: 'Eyedropper',
    shortcut: 'I',
    group: 'color',
    description: 'Pick a color from any pixel on the canvas.',
  },
];

export const TOOL_GROUPS: { id: ToolMeta['group']; label: string; tools: ToolMeta[] }[] = [
  { id: 'navigate', label: 'Navigate', tools: TOOLS.filter((t) => t.group === 'navigate') },
  { id: 'paint', label: 'Paint', tools: TOOLS.filter((t) => t.group === 'paint') },
  { id: 'shapes', label: 'Shapes', tools: TOOLS.filter((t) => t.group === 'shapes') },
  { id: 'color', label: 'Color tools', tools: TOOLS.filter((t) => t.group === 'color') },
];

export const TOOL_BY_ID = Object.fromEntries(TOOLS.map((tool) => [tool.id, tool])) as Record<
  ToolId,
  ToolMeta
>;

export function toolSupportsSize(tool: ToolId): boolean {
  const meta = TOOL_BY_ID[tool];
  return meta.minSize !== undefined && meta.maxSize !== undefined;
}

export type PaletteColor = { name: string; hex: string };

export const PALETTE: readonly PaletteColor[] = [
  // Neutrals
  { name: 'Ink', hex: '#1d1b18' },
  { name: 'Graphite', hex: '#4a4540' },
  { name: 'Pebble', hex: '#8a8378' },
  { name: 'Fog', hex: '#c9c2b6' },
  { name: 'Paper', hex: '#ffffff' },
  { name: 'Espresso', hex: '#5b3a29' },
  { name: 'Sand', hex: '#d8b98c' },
  // Warm
  { name: 'Persimmon', hex: '#d9532b' },
  { name: 'Cherry', hex: '#c92a2a' },
  { name: 'Rose', hex: '#e64980' },
  { name: 'Blush', hex: '#f8c8d4' },
  { name: 'Tangerine', hex: '#f08c00' },
  { name: 'Marigold', hex: '#fcc419' },
  { name: 'Butter', hex: '#fff3bf' },
  // Green
  { name: 'Moss', hex: '#5c940d' },
  { name: 'Leaf', hex: '#2f9e44' },
  { name: 'Mint', hex: '#8ce99a' },
  { name: 'Pine', hex: '#087f5b' },
  { name: 'Seafoam', hex: '#63e6be' },
  { name: 'Teal', hex: '#0c8599' },
  { name: 'Lagoon', hex: '#99e9f2' },
  // Cool
  { name: 'Sky', hex: '#4dabf7' },
  { name: 'Cobalt', hex: '#1c7ed6' },
  { name: 'Navy', hex: '#1864ab' },
  { name: 'Indigo', hex: '#4c6ef5' },
  { name: 'Violet', hex: '#7048e8' },
  { name: 'Lilac', hex: '#b197fc' },
  { name: 'Orchid', hex: '#ae3ec9' },
];

export const DEFAULT_COLOR = '#d9532b';
export const DEFAULT_FILL_TOLERANCE = 32;

export const DEFAULT_SIZES: Record<ToolId, number> = {
  select: 0,
  hand: 0,
  pencil: 2,
  brush: 16,
  eraser: 24,
  text: 32,
  line: 4,
  rect: 4,
  ellipse: 4,
  fill: 0,
  eyedropper: 0,
};

export function paletteNameFor(hex: string): string | null {
  return PALETTE.find((color) => color.hex.toLowerCase() === hex.toLowerCase())?.name ?? null;
}
