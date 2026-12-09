import { RecordingShell } from '@/components/RecordingShell';
import { ServiceWorkerRegister } from '@/components/DialogsAndOverlays';

export default function HomePage() {
  return (
    <>
      <ServiceWorkerRegister />
      <RecordingShell />
    </>
  );
}
