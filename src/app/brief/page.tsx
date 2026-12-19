import type { Metadata } from 'next';
import { BriefHashClient } from '@/components/brief/brief-hash-client';

export const metadata: Metadata = {
  title: 'Hiring Manager Brief — Proofline',
  description:
    'Shareable, stateless Hiring Manager Brief decoded directly from the URL hash.',
};

export default function BriefPage() {
  return <BriefHashClient />;
}
