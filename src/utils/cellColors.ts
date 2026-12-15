export interface ColorSwatch {
  name: string;
  hex: string;
}

export const BOX_COLOR_SWATCHES: ColorSwatch[] = [
  { name: 'Sun Yellow', hex: '#FDE047' },
  { name: 'Soft Butter', hex: '#FEF3C7' },
  { name: 'Mint Wash', hex: '#C6F2D6' },
  { name: 'Lime Leaf', hex: '#EAF4B8' },
  { name: 'Sky Tint', hex: '#CBE8FA' },
  { name: 'Periwinkle', hex: '#D4DCFB' },
  { name: 'Lavender', hex: '#E4D8FA' },
  { name: 'Rose Petal', hex: '#FAD9D5' },
  { name: 'Coral Blush', hex: '#FBC9CA' },
  { name: 'Warm Apricot', hex: '#FBE1B8' },
  { name: 'Kraft Sand', hex: '#EADBC4' },
  { name: 'Sage Mist', hex: '#DCECE2' },
  { name: 'Vermilion', hex: '#C84B31' },
  { name: 'Deep Indigo', hex: '#2B3A67' },
];

export function isCustomHexColor(value?: string | null): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim());
}

export function getReadableInkForHex(hex: string): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.44 ? '#1A1A22' : '#FBF9F5';
}
