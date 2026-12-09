import { useLocalSearchParams } from 'expo-router';

import { TallyHistoryScreen } from '@/features/tallies/components/TallyHistoryScreen';

/** Route "/strich-verlauf": der Verlauf eines Labels (FR-12.7). */
export default function StrichVerlauf() {
  const { labelId } = useLocalSearchParams<{ labelId: string }>();

  return <TallyHistoryScreen labelId={labelId ?? ''} />;
}
