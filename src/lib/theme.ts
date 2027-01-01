// The design's tokens (handoff README, "Design tokens"), light and dark. Text on brand, approve and danger fills is white.
import { useColorScheme } from 'react-native';

const light = {
  canvas: '#f5f5f5', surface: '#ffffff', surfaceSubtle: '#fafafa', ink: '#242424', muted: '#525252',
  brandFill: '#0f6cbd', brandText: '#0f6cbd', brandTint: '#ebf3fc', border: '#d1d1d1', line: '#e5e5e5',
  successText: '#0e6027', successTint: '#f1faf1', approveFill: '#107c10',
  warningText: '#835b00', warningTint: '#fff8e6', dangerText: '#b10e1c', dangerFill: '#c50f1f', dangerTint: '#fdf3f4',
  code: '#f3f3f3', plate: 'transparent', scrim: 'rgba(0,0,0,0.4)', toast: '#242424', stripe: 'rgba(0,0,0,0.04)',
  // the two lines of a chart, told apart by colour-blind readers too
  download: '#0f6cbd', upload: '#b35c00',
  onFill: '#ffffff', dark: false,
};

const dark: typeof light = {
  canvas: '#141414', surface: '#1f1f1f', surfaceSubtle: '#262626', ink: '#f0f0f0', muted: '#adadad',
  brandFill: '#115ea3', brandText: '#479ef5', brandTint: '#0e2a45', border: '#424242', line: '#2e2e2e',
  successText: '#54b054', successTint: '#0d2a12', approveFill: '#107c10',
  warningText: '#f2c661', warningTint: '#33270a', dangerText: '#e37d86', dangerFill: '#c50f1f', dangerTint: '#3b1215',
  code: '#0a0a0a', plate: '#ececec', scrim: 'rgba(0,0,0,0.6)', toast: '#3d3d3d', stripe: 'rgba(255,255,255,0.05)',
  download: '#479ef5', upload: '#c27a2c',
  onFill: '#ffffff', dark: true,
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}

export const MONO = 'monospace';
export const MOTION_MS = 180;
