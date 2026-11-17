
/**
 * GyanDeep Academy - Application Theme
 */

import '@/global.css';
import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#000000',
    background: '#FFFFFF',
    backgroundElement: '#F0F0F3',
    backgroundSelected: '#E0E1E6',
    textSecondary: '#60646C',
  },

  dark: {
    text: '#FFFFFF',
    background: '#000000',
    backgroundElement: '#212225',
    backgroundSelected: '#2E3135',
    textSecondary: '#B0B4BA',
  },

  // GyanDeep Academy brand colors
  PURPLE: '#611CD0',
  PURPLE_DARK: '#44109D',
  PURPLE_DEEP: '#4C02F7',

  BACKGROUND: '#F3F3FF',
  WHITE: '#FFFFFF',
  TEXT: '#1F2937',
  MUTED: '#718096',
  LAVENDER: '#C4B5FD',
  BORDER: '#E8E3F5',
} as const;

// Named exports for existing components
export const PURPLE = Colors.PURPLE;
export const PURPLE_DARK = Colors.PURPLE_DARK;
export const PURPLE_DEEP = Colors.PURPLE_DEEP;

export const BACKGROUND = Colors.BACKGROUND;
export const WHITE = Colors.WHITE;
export const TEXT = Colors.TEXT;
export const MUTED = Colors.MUTED;
export const LAVENDER = Colors.LAVENDER;
export const BORDER = Colors.BORDER;

// Combined brand palette
export const BrandColors = {
  PURPLE,
  PURPLE_DARK,
  PURPLE_DEEP,
  BACKGROUND,
  WHITE,
  TEXT,
  MUTED,
  LAVENDER,
  BORDER,
} as const;

export type ThemeColor =
  keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset =
  Platform.select({ ios: 50, android: 80 }) ?? 0;

export const MaxContentWidth = 800;
