// A placeholder until its own task builds this screen.
import { MainScreen } from '@/components/overlays';
import { BackHeader, T } from '@/components/ui';

export default function Placeholder() {
  return (
    <MainScreen>
      <BackHeader />
      <T muted style={{ padding: 16 }}>Not built yet.</T>
    </MainScreen>
  );
}
