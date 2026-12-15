import type { PaperThemeId } from '../shared/types';

export interface PaperTheme {
  id: PaperThemeId;
  name: string;
  tagline: string;
  isDark: boolean;
  swatchPaper: string;
  swatchAccent: string;
  swatchInk: string;
  vars: {
    deskBg: string;
    sidebarBg: string;
    paperBg: string;
    paperElevated: string;
    paperMuted: string;
    ink: string;
    inkSecondary: string;
    inkMuted: string;
    ruleHairline: string;
    ruleStrong: string;
    accent: string;
    accentSoft: string;
    accentText: string;
    coreBg: string;
    pillarBg: string;
    focusBg: string;
    doneInk: string;
    doneBg: string;
    decayInk: string;
    decayBg: string;
    heat0: string;
    heat1: string;
    heat2: string;
    heat3: string;
    heat4: string;
  };
  pillarTints?: Record<number, { headerBg: string; cellBg: string; borderTint: string }>;
}

export const PAPER_THEMES: PaperTheme[] = [
  {
    id: 'washi-cream',
    name: 'Washi Cream',
    tagline: 'Warm Japanese cotton stationery & vermilion seal ink',
    isDark: false,
    swatchPaper: '#FBF8F1',
    swatchAccent: '#B5382A',
    swatchInk: '#1F1B16',
    vars: {
      deskBg: '#EAE3D5',
      sidebarBg: '#F3EDE0',
      paperBg: '#FBF8F1',
      paperElevated: '#FFFDF8',
      paperMuted: '#F3ECE0',
      ink: '#1F1B16',
      inkSecondary: '#4E463D',
      inkMuted: '#887E72',
      ruleHairline: '#DDD4C3',
      ruleStrong: '#4A4035',
      accent: '#B5382A',
      accentSoft: 'rgba(181, 56, 42, 0.10)',
      accentText: '#FFFFFF',
      coreBg: '#FDF3EF',
      pillarBg: '#F5EFE3',
      focusBg: '#FFFBF2',
      doneInk: '#2F6B48',
      doneBg: 'rgba(47, 107, 72, 0.11)',
      decayInk: '#B45309',
      decayBg: 'rgba(217, 119, 6, 0.12)',
      heat0: '#ECE5D8',
      heat1: '#E8BFB4',
      heat2: '#DC8E7E',
      heat3: '#C85E4E',
      heat4: '#9E2D20',
    },
  },
  {
    id: 'muji-grid',
    name: 'Muji Grid',
    tagline: 'Crisp bright white architectural drafting pad',
    isDark: false,
    swatchPaper: '#FFFFFF',
    swatchAccent: '#B84A39',
    swatchInk: '#1E242B',
    vars: {
      deskBg: '#E6E5E0',
      sidebarBg: '#F3F2EE',
      paperBg: '#FFFFFF',
      paperElevated: '#FFFFFF',
      paperMuted: '#F6F6F3',
      ink: '#1E242B',
      inkSecondary: '#4C5663',
      inkMuted: '#8B939E',
      ruleHairline: '#D8DADE',
      ruleStrong: '#2C333C',
      accent: '#B84A39',
      accentSoft: 'rgba(184, 74, 57, 0.09)',
      accentText: '#FFFFFF',
      coreBg: '#FDF5F3',
      pillarBg: '#F7F7F5',
      focusBg: '#FAFBFD',
      doneInk: '#236B52',
      doneBg: 'rgba(35, 107, 82, 0.10)',
      decayInk: '#B45309',
      decayBg: 'rgba(217, 119, 6, 0.11)',
      heat0: '#ECEEEB',
      heat1: '#C5D8CE',
      heat2: '#89B49F',
      heat3: '#4E8E72',
      heat4: '#236B52',
    },
  },
  {
    id: 'archival-kraft',
    name: 'Archival Kraft',
    tagline: 'Sun-warmed manila notebook & sepia espresso ink',
    isDark: false,
    swatchPaper: '#EFE5D1',
    swatchAccent: '#9A3F1F',
    swatchInk: '#2B1F16',
    vars: {
      deskBg: '#D8CBB3',
      sidebarBg: '#E6DAC4',
      paperBg: '#F1E8D6',
      paperElevated: '#F6EFE0',
      paperMuted: '#E7DCC6',
      ink: '#2B1F16',
      inkSecondary: '#584536',
      inkMuted: '#8B7765',
      ruleHairline: '#CFC0A6',
      ruleStrong: '#4D3929',
      accent: '#9A3F1F',
      accentSoft: 'rgba(154, 63, 31, 0.11)',
      accentText: '#FFF8F0',
      coreBg: '#ECDBC8',
      pillarBg: '#E9DEC9',
      focusBg: '#F6EFE1',
      doneInk: '#3A5F3D',
      doneBg: 'rgba(58, 95, 61, 0.13)',
      decayInk: '#9A3412',
      decayBg: 'rgba(194, 65, 12, 0.13)',
      heat0: '#E2D6BF',
      heat1: '#D8B398',
      heat2: '#C78863',
      heat3: '#AE5F39',
      heat4: '#8A3718',
    },
  },
  {
    id: 'sage-ledger',
    name: 'Sage Ledger',
    tagline: 'Eye-ease archival green-tinted accountant paper',
    isDark: false,
    swatchPaper: '#EDF3EB',
    swatchAccent: '#2A6347',
    swatchInk: '#172920',
    vars: {
      deskBg: '#DCE5DA',
      sidebarBg: '#E4EDE2',
      paperBg: '#F0F5EE',
      paperElevated: '#F7FAF5',
      paperMuted: '#E5EEE3',
      ink: '#172920',
      inkSecondary: '#41594D',
      inkMuted: '#788E82',
      ruleHairline: '#C9D8C6',
      ruleStrong: '#2C4A3B',
      accent: '#2A6347',
      accentSoft: 'rgba(42, 99, 71, 0.11)',
      accentText: '#FFFFFF',
      coreBg: '#E4EFE3',
      pillarBg: '#E8F0E6',
      focusBg: '#F6FAF5',
      doneInk: '#1F6A4A',
      doneBg: 'rgba(31, 106, 74, 0.13)',
      decayInk: '#A16207',
      decayBg: 'rgba(202, 138, 4, 0.13)',
      heat0: '#DDE8DB',
      heat1: '#B3D2BC',
      heat2: '#7CB390',
      heat3: '#478E67',
      heat4: '#236343',
    },
  },
  {
    id: 'pastel-mandala',
    name: 'Pastel Mandala',
    tagline: 'Fine Bristol white with watercolor pillar washes',
    isDark: false,
    swatchPaper: '#FFFFFF',
    swatchAccent: '#7C3AED',
    swatchInk: '#1D1D24',
    vars: {
      deskBg: '#E9E8EC',
      sidebarBg: '#F5F4F7',
      paperBg: '#FFFFFF',
      paperElevated: '#FFFFFF',
      paperMuted: '#F7F6FA',
      ink: '#1A1A22',
      inkSecondary: '#4B4B5B',
      inkMuted: '#86869A',
      ruleHairline: '#D4D6DC',
      ruleStrong: '#525866',
      accent: '#7C3AED',
      accentSoft: 'rgba(124, 58, 237, 0.10)',
      accentText: '#FFFFFF',
      coreBg: '#FDE047',
      pillarBg: '#F6F5F9',
      focusBg: '#FAF8FF',
      doneInk: '#15803D',
      doneBg: 'rgba(21, 128, 61, 0.12)',
      decayInk: '#B45309',
      decayBg: 'rgba(217, 119, 6, 0.12)',
      heat0: '#EEECEF',
      heat1: '#DDD6FE',
      heat2: '#C4B5FD',
      heat3: '#9F7AEA',
      heat4: '#6D28D9',
    },
    pillarTints: {
      0: { headerBg: '#C6F2D6', cellBg: '#F4FCF7', borderTint: '#A7E4BE' }, // mint green (top-left)
      1: { headerBg: '#EAF4B8', cellBg: '#FBFDF2', borderTint: '#D8E78E' }, // soft lemon-lime (top-mid)
      2: { headerBg: '#FAD9D5', cellBg: '#FEF7F6', borderTint: '#F2BEB8' }, // soft rose-peach (top-right)
      3: { headerBg: '#CBE8FA', cellBg: '#F4FAFE', borderTint: '#A5D5F5' }, // sky blue (mid-left)
      4: { headerBg: '#E4D8FA', cellBg: '#FAF7FE', borderTint: '#CCB8F5' }, // lavender (mid-right)
      5: { headerBg: '#FBE1B8', cellBg: '#FEF9F1', borderTint: '#F4C98B' }, // warm apricot (bottom-left)
      6: { headerBg: '#FBC9CA', cellBg: '#FFF6F6', borderTint: '#F5A6A8' }, // soft coral/blush (bottom-mid)
      7: { headerBg: '#D4DCFB', cellBg: '#F5F7FE', borderTint: '#B4C2F6' }, // periwinkle (bottom-right)
    },
  },
  {
    id: 'kyoto-indigo',
    name: 'Kyoto Indigo',
    tagline: 'Midnight cotton rag paper with warm bone ink',
    isDark: true,
    swatchPaper: '#161B24',
    swatchAccent: '#E07A52',
    swatchInk: '#ECE6DA',
    vars: {
      deskBg: '#0E1219',
      sidebarBg: '#121720',
      paperBg: '#171D27',
      paperElevated: '#1E2532',
      paperMuted: '#1B222E',
      ink: '#ECE6DA',
      inkSecondary: '#B9B2A5',
      inkMuted: '#787E8B',
      ruleHairline: '#2A3343',
      ruleStrong: '#647087',
      accent: '#E07A52',
      accentSoft: 'rgba(224, 122, 82, 0.16)',
      accentText: '#14171F',
      coreBg: '#261E1E',
      pillarBg: '#1E2533',
      focusBg: '#222A39',
      doneInk: '#6EE7B7',
      doneBg: 'rgba(110, 231, 183, 0.13)',
      decayInk: '#FBBF24',
      decayBg: 'rgba(251, 191, 36, 0.13)',
      heat0: '#212836',
      heat1: '#4D322A',
      heat2: '#7A4634',
      heat3: '#B15E42',
      heat4: '#E07A52',
    },
  },
];

export function getThemeById(id: PaperThemeId): PaperTheme {
  return PAPER_THEMES.find((t) => t.id === id) ?? PAPER_THEMES[0];
}

export function applyThemeToDocument(theme: PaperTheme, paperGrain: number): void {
  const root = document.documentElement;
  root.dataset.theme = theme.id;
  root.dataset.dark = theme.isDark ? 'true' : 'false';

  const v = theme.vars;
  root.style.setProperty('--desk-bg', v.deskBg);
  root.style.setProperty('--sidebar-bg', v.sidebarBg);
  root.style.setProperty('--paper-bg', v.paperBg);
  root.style.setProperty('--paper-elevated', v.paperElevated);
  root.style.setProperty('--paper-muted', v.paperMuted);
  root.style.setProperty('--ink', v.ink);
  root.style.setProperty('--ink-secondary', v.inkSecondary);
  root.style.setProperty('--ink-muted', v.inkMuted);
  root.style.setProperty('--rule-hairline', v.ruleHairline);
  root.style.setProperty('--rule-strong', v.ruleStrong);
  root.style.setProperty('--accent', v.accent);
  root.style.setProperty('--accent-soft', v.accentSoft);
  root.style.setProperty('--accent-text', v.accentText);
  root.style.setProperty('--core-bg', v.coreBg);
  root.style.setProperty('--pillar-bg', v.pillarBg);
  root.style.setProperty('--focus-bg', v.focusBg);
  root.style.setProperty('--done-ink', v.doneInk);
  root.style.setProperty('--done-bg', v.doneBg);
  root.style.setProperty('--decay-ink', v.decayInk);
  root.style.setProperty('--decay-bg', v.decayBg);
  root.style.setProperty('--heat-0', v.heat0);
  root.style.setProperty('--heat-1', v.heat1);
  root.style.setProperty('--heat-2', v.heat2);
  root.style.setProperty('--heat-3', v.heat3);
  root.style.setProperty('--heat-4', v.heat4);

  const clampedGrain = Math.max(0, Math.min(100, paperGrain));
  const opacity = theme.isDark ? (clampedGrain / 100) * 0.08 : (clampedGrain / 100) * 0.14;
  root.style.setProperty('--paper-grain-opacity', opacity.toFixed(3));
}
