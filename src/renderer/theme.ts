// src/renderer/theme.ts
import { alpha, createTheme, CSSVariablesResolver, MantineColorsTuple, rem } from '@mantine/core';

// "Night" — the stage. Mantine reads dark[7] as the page, dark[6] for
// surfaces/inputs, dark[5] for hover, dark[4] for borders, dark[2] for dimmed.
const night: MantineColorsTuple = [
  '#ECEBFF', // 0 text
  '#C9C7EE', // 1
  '#9C9AC6', // 2 dimmed
  '#6F6C9E', // 3 placeholder
  '#34325F', // 4 borders
  '#26244B', // 5 hover
  '#1C1B38', // 6 panels / inputs
  '#13122A', // 7 page
  '#0F0E23', // 8 chrome (sidebar, header)
  '#0A0919', // 9
];

// "Burst" — P1 side: actions, selection, live.
const burst: MantineColorsTuple = ['#FFE8EE', '#FFD0DC', '#FFA2B8', '#FF7395', '#FF4F79', '#F43E6C', '#DC2F5C', '#BD234D', '#9E1A40', '#801233'];

// "Azure" — P2 side: data, links, information.
const azure: MantineColorsTuple = ['#E6F3FF', '#CCE6FF', '#9BCDFF', '#69B3FF', '#4AA8FF', '#2F93F5', '#1F7FE0', '#1669C2', '#1057A3', '#0B4686'];

// "Champion" — #1s, winners, gold medals.
const gold: MantineColorsTuple = ['#FFF8E3', '#FFEDBA', '#FDE08C', '#F8D166', '#F2C14E', '#E3AC33', '#C79325', '#A6791C', '#856015', '#694B10'];

const mint: MantineColorsTuple = ['#E3FBF1', '#C2F3DE', '#8EE7C3', '#5BDAA8', '#3CCB8F', '#2BB47D', '#1F9A69', '#177E56', '#106444', '#0A4C33'];

export const DISPLAY_FONT = 'Bahnschrift, "DejaVu Sans Condensed", "Arial Narrow", "Segoe UI", sans-serif';
export const BODY_FONT = '"Segoe UI Variable Text", "Segoe UI", Inter, system-ui, -apple-system, sans-serif';

export const theme = createTheme({
  colors: { dark: night, burst, azure, gold, mint },
  primaryColor: 'burst',
  primaryShade: { light: 5, dark: 4 },
  black: '#0A0919',
  white: '#ECEBFF',
  fontFamily: BODY_FONT,
  fontFamilyMonospace: '"Cascadia Mono", Consolas, "DejaVu Sans Mono", monospace',
  headings: {
    fontFamily: DISPLAY_FONT,
    fontWeight: '600',
    sizes: {
      h1: { fontSize: rem(30), lineHeight: '1.15' },
      h2: { fontSize: rem(22), lineHeight: '1.2' },
      h3: { fontSize: rem(18), lineHeight: '1.25' },
      h4: { fontSize: rem(15), lineHeight: '1.3' },
    },
  },
  defaultRadius: 'sm',
  radius: { xs: rem(2), sm: rem(4), md: rem(6), lg: rem(8), xl: rem(12) },
  cursorType: 'pointer',
  focusRing: 'auto',
  components: {
    Button: { defaultProps: { radius: 'sm' }, styles: { root: { fontWeight: 600 } } },
    Badge: { defaultProps: { radius: 'sm', variant: 'light' }, styles: { root: { textTransform: 'none', fontWeight: 600, letterSpacing: 0 } } },
    Drawer: { defaultProps: { position: 'right', size: 760, overlayProps: { backgroundOpacity: 0.45, blur: 2 } } },
    Modal: { defaultProps: { centered: true, radius: 'md', overlayProps: { backgroundOpacity: 0.55, blur: 2 } } },
    Tooltip: { defaultProps: { openDelay: 250, withArrow: true, color: 'dark' } },
    Table: { defaultProps: { verticalSpacing: 6, highlightOnHover: true } },
    SegmentedControl: { defaultProps: { radius: 'sm' } },
    Paper: { defaultProps: { radius: 'md' } },
    Menu: { defaultProps: { radius: 'md', shadow: 'md' } },
    Popover: { defaultProps: { radius: 'md', shadow: 'md' } },
  },
});

/**
 * Mantine derives the text colour of light/subtle buttons and the colour of
 * outline buttons from the primary shade. With our bright primary (shade 4)
 * that lands on the palest shade, which reads as white on the dark panels.
 * Point them at shades that keep their hue instead.
 */
export const cssVariablesResolver: CSSVariablesResolver = (t) => {
  const dark: Record<string, string> = {};
  for (const name of Object.keys(t.colors)) {
    if (name === 'dark' || name === 'gray') continue;
    dark[`--mantine-color-${name}-light-color`] = `var(--mantine-color-${name}-3)`;
    dark[`--mantine-color-${name}-outline`] = `var(--mantine-color-${name}-4)`;
    dark[`--mantine-color-${name}-outline-hover`] = alpha(t.colors[name][4], 0.12);
  }
  return { variables: {}, light: {}, dark };
};
