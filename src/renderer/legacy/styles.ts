// @ts-nocheck — kept from the previous version; typed checks are relaxed for these screens.
// src/renderer/legacy/styles.ts
//
// Style tokens for the Circuits and Top 8 screens. They mirror the app theme
// (src/renderer/theme.ts and styles/app.css) so these screens match the rest
// of the app: night page, flat panels with 1px lines, burst for the one main
// action in an area, azure for data and information, gold for champions.

export const colors = {
  // Surfaces
  background: '#13122A', // wells, inputs and table stripes inside panels
  surface: '#1C1B38', // panels, cards and dialogs
  surfaceLight: '#26244B', // raised: secondary buttons, hover, selection
  surfaceDark: '#0F0E23', // chrome
  overlay: 'rgba(8, 7, 20, 0.66)',

  // Text
  text: '#ECEBFF',
  textDim: '#9C9AC6',
  textFaint: '#6F6C9E',
  textBright: '#FFFFFF',

  // Lines
  border: '#34325F', // inputs and button outlines
  borderLight: '#2C2A55', // dividers inside panels
  borderSoft: '#222046', // panel edges

  // Accents
  primary: '#FF4F79', // burst: the main action, selection
  primaryHover: '#FF7395',
  primaryGradient: '#FF4F79',
  primarySoft: 'rgba(255, 79, 121, 0.12)',
  primaryLine: 'rgba(255, 79, 121, 0.45)',
  azure: '#4AA8FF', // data and information
  azureText: '#8CC6FF',
  azureSoft: 'rgba(74, 168, 255, 0.12)',
  azureLine: 'rgba(74, 168, 255, 0.35)',
  gold: '#F2C14E', // champions, warnings, "on the bubble"
  goldSoft: 'rgba(242, 193, 78, 0.12)',
  goldLine: 'rgba(242, 193, 78, 0.35)',
  silver: '#C9D1E6',
  bronze: '#D9925B',
  mint: '#3CCB8F', // done, saved, safe
  mintSoft: 'rgba(60, 203, 143, 0.12)',
  mintLine: 'rgba(60, 203, 143, 0.35)',

  // Status
  success: '#3CCB8F',
  error: '#FF6B6B',
  dangerSoft: 'rgba(255, 107, 107, 0.10)',
  dangerLine: 'rgba(255, 107, 107, 0.38)',
  warning: '#F2C14E',
};

export const spacing = {
  xs: '4px',
  sm: '8px',
  md: '16px',
  lg: '24px',
  xl: '32px',
  xxl: '48px',
};

export const borderRadius = {
  sm: '4px',
  md: '6px',
  lg: '8px',
  xl: '12px',
};

export const fontSize = {
  xs: '12px',
  sm: '14px',
  md: '16px',
  lg: '18px',
  xl: '22px',
  xxl: '28px',
  xxxl: '36px',
};

export const fontFamily = '"Segoe UI Variable Text", "Segoe UI", Inter, system-ui, -apple-system, sans-serif';
export const displayFont = 'Bahnschrift, "DejaVu Sans Condensed", "Arial Narrow", "Segoe UI", sans-serif';

/** Condensed display type for headings, names and numbers. */
export const display = { fontFamily: displayFont, fontStretch: '87%' as const };

/** Background, text and border for a message box of the given kind. */
export function statusTone(type: string) {
  if (type === 'error') return { backgroundColor: colors.dangerSoft, color: colors.error, border: `1px solid ${colors.dangerLine}` };
  if (type === 'success') return { backgroundColor: colors.mintSoft, color: colors.mint, border: `1px solid ${colors.mintLine}` };
  return { backgroundColor: colors.azureSoft, color: colors.azureText, border: `1px solid ${colors.azureLine}` };
}

export const cardStyle = {
  backgroundColor: colors.surface,
  border: `1px solid ${colors.borderSoft}`,
  borderRadius: borderRadius.lg,
  padding: spacing.lg,
  minHeight: '300px',
};

export const cardTitleStyle = {
  ...display,
  fontSize: fontSize.lg,
  fontWeight: 600,
  color: colors.text,
  marginBottom: spacing.md,
};

export const flex = {
  row: (gap = spacing.md) => ({
    display: 'flex',
    gap,
    alignItems: 'center',
    flexWrap: 'wrap' as const,
  }),
  col: (gap = spacing.md) => ({
    display: 'flex',
    flexDirection: 'column' as const,
    gap,
  }),
};

// ── Animations ──
export const animations = {
  transition: 'all 0.15s ease',
  slide: '0.25s cubic-bezier(0.4, 0, 0.2, 1)',
  fade: '0.2s ease-in-out',
};
