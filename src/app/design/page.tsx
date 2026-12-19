import type { Metadata } from 'next';
import { DesignShowcase } from '@/components/design-showcase';

export const metadata: Metadata = {
  title: 'Design System — Proofline',
  description:
    'Visual tokens, typography, semantic status pairs, and component showcase for Proofline.',
};

export default function DesignPage() {
  return <DesignShowcase />;
}
