import type { SiteSettings } from '@/types';

export const DEFAULT_THEME_MANAGEMENT: SiteSettings['themeManagement'] = {
  defaultTheme: 'system',
  darkModeEnabled: true,
  light: {
    background: '#FAFAF8',
    secondaryBackground: '#F1EEE8',
    cardBackground: '#FFFFFF',
    text: '#24211D',
    heading: '#151411',
    buttonBackground: '#171614',
    buttonText: '#FAFAF8',
    border: '#D8D1C6',
    accent: '#A8875D',
    navigationBackground: '#FAFAF8',
    footerBackground: '#171614',
  },
  dark: {
    background: '#171614',
    secondaryBackground: '#211F1B',
    cardBackground: '#26231F',
    text: '#E8E2D8',
    heading: '#F5F1E8',
    buttonBackground: '#D8CBB8',
    buttonText: '#171614',
    border: '#49443C',
    accent: '#D8CBB8',
    navigationBackground: '#171614',
    footerBackground: '#100F0D',
  },
};
