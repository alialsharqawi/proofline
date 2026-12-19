import Link from 'next/link';
import { T1Workbench } from '@/components/t1-workbench';

export default function DebugPage() {
  return (
    <main className="min-h-screen">
      <div className="mx-auto max-w-5xl px-4 pt-4">
        <Link
          href="/"
          className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          ← Back to Proofline
        </Link>
      </div>
      <T1Workbench />
    </main>
  );
}
