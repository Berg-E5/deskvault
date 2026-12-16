import { EnvColor } from '../../shared/types';

export const ENV_COLOR_META: Record<
  EnvColor,
  { label: string; dotClass: string; borderTopClass: string; badgeClass: string }
> = {
  none: {
    label: '默认',
    dotClass: '',
    borderTopClass: '',
    badgeClass: '',
  },
  red: {
    label: '生产 (红)',
    dotClass: 'bg-rose-500',
    borderTopClass: 'border-t-2 border-t-rose-500',
    badgeClass: 'bg-rose-500/15 text-rose-400',
  },
  amber: {
    label: '业务 (橙)',
    dotClass: 'bg-amber-400',
    borderTopClass: 'border-t-2 border-t-amber-400',
    badgeClass: 'bg-amber-500/15 text-amber-400',
  },
  emerald: {
    label: '测试 (绿)',
    dotClass: 'bg-emerald-400',
    borderTopClass: 'border-t-2 border-t-emerald-400',
    badgeClass: 'bg-emerald-500/15 text-emerald-400',
  },
  sky: {
    label: '办公 (蓝)',
    dotClass: 'bg-sky-400',
    borderTopClass: 'border-t-2 border-t-sky-400',
    badgeClass: 'bg-sky-500/15 text-sky-400',
  },
  violet: {
    label: '个人 (紫)',
    dotClass: 'bg-violet-400',
    borderTopClass: 'border-t-2 border-t-violet-400',
    badgeClass: 'bg-violet-500/15 text-violet-400',
  },
};
