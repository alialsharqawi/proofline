import Link from 'next/link';
import { T1Workbench } from '@/components/t1-workbench';

export default function DebugPage() {
  return (
    <main className="min-h-screen">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 pt-4">
        <Link
          href="/"
          className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          ← Back to Proofline
        </Link>
        <Link
          href="/design"
          className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Design system preview →
        </Link>
      </div>
      <T1Workbench />
    </main>
  );
}
