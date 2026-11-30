import Svg, { Path } from 'react-native-svg';
import { ICON_PATHS, type IconName } from '@/lib/icon-paths';

/** A Fluent System Icon, 24 px Regular unless the name ends `_filled`. */
export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      {ICON_PATHS[name].map((d, i) => <Path key={i} d={d} fill={color} />)}
    </Svg>
  );
}
