import type { CellWithStats, Chart } from '../../shared/types';
import type { PaperTheme } from '../themes';
import { getReadableInkForHex, isCustomHexColor } from './cellColors';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapText(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  const words = cleaned.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w.length > maxCharsPerLine ? w.slice(0, maxCharsPerLine - 1) + '…' : w;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

export function buildChartSvg(chart: Chart, cells: CellWithStats[], theme: PaperTheme): string {
  const width = 1800;
  const height = 1880;
  const padX = 90;
  const headerH = 130;
  const footerH = 70;
  const gridSize = width - padX * 2; // 1620 -> 180px per cell!
  const cellSize = gridSize / 9;
  const gridTop = headerH;

  const v = theme.vars;
  const cellMap = new Map<string, CellWithStats>();
  for (const c of cells) {
    cellMap.set(`${c.grid_x},${c.grid_y}`, c);
  }

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
  );
  // Paper background
  parts.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="${v.paperBg}"/>`);

  // Subtle architectural crop marks at sheet corners
  const cm = 24;
  parts.push(
    `<g stroke="${v.ruleHairline}" stroke-width="1.5">
      <line x1="36" y1="36" x2="${36 + cm}" y2="36"/><line x1="36" y1="36" x2="36" y2="${36 + cm}"/>
      <line x1="${width - 36}" y1="36" x2="${width - 36 - cm}" y2="36"/><line x1="${width - 36}" y1="36" x2="${width - 36}" y2="${36 + cm}"/>
      <line x1="36" y1="${height - 36}" x2="${36 + cm}" y2="${height - 36}"/><line x1="36" y1="${height - 36}" x2="36" y2="${height - 36 - cm}"/>
      <line x1="${width - 36}" y1="${height - 36}" x2="${width - 36 - cm}" y2="${height - 36}"/><line x1="${width - 36}" y1="${height - 36}" x2="${width - 36}" y2="${height - 36 - cm}"/>
    </g>`
  );

  // Header typography
  parts.push(
    `<text x="${padX}" y="76" font-family="Iowan Old Style, Palatino, Georgia, serif" font-size="38" font-weight="600" fill="${v.ink}">${escapeXml(chart.title)}</text>`
  );
  parts.push(
    `<text x="${padX}" y="106" font-family="-apple-system, BlinkMacSystemFont, Helvetica Neue, sans-serif" font-size="16" fill="${v.inkMuted}">${escapeXml(chart.subtitle || 'Harada 9×9 Life Sheet')} · ${chart.year}</text>`
  );
  parts.push(
    `<text x="${width - padX}" y="78" text-anchor="end" font-family="Iowan Old Style, Georgia, serif" font-size="22" font-weight="600" letter-spacing="4" fill="${v.accent}">YOU</text>`
  );
  parts.push(
    `<text x="${width - padX}" y="104" text-anchor="end" font-family="-apple-system, sans-serif" font-size="13" fill="${v.inkMuted}">ARRANGE YOUR LIFE</text>`
  );

  // Draw 81 cells
  for (let gy = 0; gy < 9; gy++) {
    for (let gx = 0; gx < 9; gx++) {
      const cell = cellMap.get(`${gx},${gy}`);
      const x = padX + gx * cellSize;
      const y = gridTop + gy * cellSize;

      let bg = v.paperBg;
      let textColor = v.ink;
      let fontWeight = '400';
      let fontSize = 18;
      let fontFamily = '-apple-system, BlinkMacSystemFont, Helvetica Neue, sans-serif';

      if (cell) {
        const tint = theme.pillarTints && cell.pillar_index >= 0 ? theme.pillarTints[cell.pillar_index] : null;
        const hasCustomHex = isCustomHexColor(cell.color_tag);
        if (cell.type === 'core') {
          bg = hasCustomHex ? cell.color_tag : v.coreBg;
          textColor = hasCustomHex
            ? getReadableInkForHex(cell.color_tag)
            : theme.pillarTints
            ? v.ink
            : v.accent;
          fontWeight = '700';
          fontSize = 22;
          fontFamily = 'Iowan Old Style, Palatino, Georgia, serif';
        } else if (cell.type === 'pillar_center' || cell.type === 'pillar_outer') {
          bg = hasCustomHex ? cell.color_tag : tint ? tint.headerBg : v.pillarBg;
          textColor = hasCustomHex
            ? getReadableInkForHex(cell.color_tag)
            : theme.pillarTints
            ? v.ink
            : cell.type === 'pillar_outer'
            ? v.accent
            : v.ink;
          fontWeight = '700';
          fontSize = 20;
          fontFamily = 'Iowan Old Style, Palatino, Georgia, serif';
        } else {
          bg = hasCustomHex
            ? cell.color_tag
            : tint
            ? tint.cellBg
            : cell.is_active_focus
            ? v.focusBg
            : v.paperBg;
          textColor = hasCustomHex ? getReadableInkForHex(cell.color_tag) : v.ink;
          fontWeight = cell.is_active_focus ? '600' : '400';
        }
      }

      parts.push(
        `<rect x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" fill="${bg}" stroke="${v.ruleHairline}" stroke-width="1"/>`
      );

      // Active focus vermilion bookmark dot
      if (cell && cell.is_active_focus === 1 && cell.type === 'action') {
        parts.push(`<circle cx="${x + cellSize - 16}" cy="${y + 16}" r="5" fill="${v.accent}"/>`);
      }

      if (cell && cell.text.trim()) {
        const lines = wrapText(cell.text, cell.type === 'core' ? 14 : 17, 5);
        const lineHeight = fontSize * 1.28;
        const totalTextH = lines.length * lineHeight;
        const startY = y + (cellSize - totalTextH) / 2 + fontSize * 0.85;
        lines.forEach((line, i) => {
          parts.push(
            `<text x="${x + cellSize / 2}" y="${(startY + i * lineHeight).toFixed(1)}" text-anchor="middle" font-family="${fontFamily}" font-size="${fontSize}" font-weight="${fontWeight}" fill="${textColor}">${escapeXml(line)}</text>`
          );
        });
      }
    }
  }

  // Bold architectural 3x3 block dividers
  for (let i = 0; i <= 3; i++) {
    const pos = i * (cellSize * 3);
    const sw = i === 0 || i === 3 ? 3 : 2.5;
    parts.push(
      `<line x1="${padX + pos}" y1="${gridTop}" x2="${padX + pos}" y2="${gridTop + gridSize}" stroke="${v.ruleStrong}" stroke-width="${sw}"/>`
    );
    parts.push(
      `<line x1="${padX}" y1="${gridTop + pos}" x2="${padX + gridSize}" y2="${gridTop + pos}" stroke="${v.ruleStrong}" stroke-width="${sw}"/>`
    );
  }

  // Footer
  const stampDate = new Date().toISOString().slice(0, 10);
  parts.push(
    `<text x="${padX}" y="${gridTop + gridSize + 44}" font-family="-apple-system, sans-serif" font-size="13" fill="${v.inkMuted}">Exported from YOU (.mmb local-first) · ${stampDate}</text>`
  );
  parts.push(
    `<text x="${width - padX}" y="${gridTop + gridSize + 44}" text-anchor="end" font-family="-apple-system, sans-serif" font-size="13" fill="${v.inkMuted}">● Active Daily Focus</text>`
  );

  parts.push('</svg>');
  return parts.join('\n');
}

export async function svgToPngDataUrl(svgMarkup: string, scale = 1.5): Promise<string> {
  return new Promise((resolve, reject) => {
    const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable');
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/png'));
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to render SVG to PNG'));
    };
    img.src = url;
  });
}
