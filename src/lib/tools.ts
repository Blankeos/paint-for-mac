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
    description: 'Drag a box to select. Drag inside it to move the pixels.',
  },
  {
    id: 'hand',
    label: 'Pan',
    shortcut: 'H',
    group: 'navigate',
    description: 'Drag to pan the canvas. Space + drag pans from any tool.',
  },
  {
    id: 'pencil',
    label: 'Pencil',
    shortcut: 'P',
    group: 'paint',
    description: 'Draws a thin freehand line.',
    defaultSize: 2,
    minSize: 1,
    maxSize: 24,
  },
  {
    id: 'brush',
    label: 'Brush',
    shortcut: 'B',
    group: 'paint',
    description: 'Round brush. Pick a size below or press [ and ].',
    defaultSize: 16,
    minSize: 1,
    maxSize: 96,
  },
  {
    id: 'eraser',
    label: 'Eraser',
    shortcut: 'E',
    group: 'paint',
    description: 'Erases back to the canvas background.',
    defaultSize: 24,
    minSize: 1,
    maxSize: 96,
  },
  {
    id: 'text',
    label: 'Text',
    shortcut: 'T',
    group: 'paint',
    description: 'Click the canvas to type. Font, size and style are below.',
    defaultSize: 32,
    minSize: 10,
    maxSize: 120,
  },
  {
    id: 'line',
    label: 'Line',
    shortcut: 'L',
    group: 'shapes',
    description: 'Drag to draw a straight line. Hold Shift to snap.',
    defaultSize: 4,
    minSize: 1,
    maxSize: 32,
  },
  {
    id: 'rect',
    label: 'Rectangle',
    shortcut: 'R',
    group: 'shapes',
    description: 'Drag to draw a rectangle. Hold Shift for a square.',
    defaultSize: 4,
    minSize: 1,
    maxSize: 32,
  },
  {
    id: 'ellipse',
    label: 'Ellipse',
    shortcut: 'O',
    group: 'shapes',
    description: 'Drag to draw an ellipse. Hold Shift for a circle.',
    defaultSize: 4,
    minSize: 1,
    maxSize: 32,
  },
  {
    id: 'fill',
    label: 'Fill',
    shortcut: 'G',
    group: 'color',
    description: 'Click to fill an area with Color 1; right-click fills with Color 2.',
  },
  {
    id: 'eyedropper',
    label: 'Eyedropper',
    shortcut: 'I',
    group: 'color',
    description: 'Click a pixel to pick Color 1; right-click picks Color 2.',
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
  // Row 1 — classic Paint colors
  { name: 'Black', hex: '#000000' },
  { name: 'Dark gray', hex: '#7f7f7f' },
  { name: 'Dark red', hex: '#880015' },
  { name: 'Red', hex: '#ed1c24' },
  { name: 'Orange', hex: '#ff7f27' },
  { name: 'Yellow', hex: '#fff200' },
  { name: 'Green', hex: '#22b14c' },
  { name: 'Turquoise', hex: '#00a2e8' },
  { name: 'Indigo', hex: '#3f48cc' },
  { name: 'Purple', hex: '#a349a4' },
  // Row 2 — classic Paint colors
  { name: 'White', hex: '#ffffff' },
  { name: 'Light gray', hex: '#c3c3c3' },
  { name: 'Brown', hex: '#b97a57' },
  { name: 'Pink', hex: '#ffaec9' },
  { name: 'Gold', hex: '#ffc90e' },
  { name: 'Light yellow', hex: '#efe4b0' },
  { name: 'Lime', hex: '#b5e61d' },
  { name: 'Light blue', hex: '#99d9ea' },
  { name: 'Blue-gray', hex: '#7092be' },
  { name: 'Lavender', hex: '#c8bfe7' },
];

export const DEFAULT_COLOR = '#000000';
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
