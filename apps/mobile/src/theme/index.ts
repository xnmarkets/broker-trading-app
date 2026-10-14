import { Platform } from 'react-native';

/** Dark, ink-blue surfaces; mint for buy/profit, coral for sell/loss, iris for brand and selection. */
export const colors = {
  bg: '#06080B',
  surface: '#0D1015',
  surface2: '#13171E',
  surface3: '#1A1F28',
  border: '#1E242E',
  borderStrong: '#2A313D',

  text: '#EDF0F5',
  textDim: '#A2ABB9',
  textMute: '#636D7C',
  textFaint: '#3E4652',

  accent: '#8A7BFF',
  accentStrong: '#6F5CF6',
  accentDim: 'rgba(138,123,255,0.14)',

  up: '#22D39A',
  upStrong: '#12B883',
  upDim: 'rgba(34,211,154,0.12)',
  down: '#FF5470',
  downStrong: '#EC3A58',
  downDim: 'rgba(255,84,112,0.12)',

  warn: '#F7B955',
  warnDim: 'rgba(247,185,85,0.12)',
  info: '#5FB0FF',

  overlay: 'rgba(3,4,7,0.72)',
} as const;

export const font = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  mono: 'JetBrainsMono_500Medium',
  monoRegular: 'JetBrainsMono_400Regular',
  monoBold: 'JetBrainsMono_700Bold',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28, xxxl: 40 } as const;
export const radius = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 } as const;

export const shadow = Platform.select({
  android: { elevation: 12 },
  default: {
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
});

export const pnlColor = (v: string | number | null | undefined) => {
  const n = Number(v ?? 0);
  return n > 0 ? colors.up : n < 0 ? colors.down : colors.textDim;
};
