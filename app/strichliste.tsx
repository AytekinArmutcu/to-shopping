import { useLocalSearchParams } from 'expo-router';

import { TallyListScreen } from '@/features/tallies/components/TallyListScreen';

/** Route "/strichliste": eine Strichliste mit ihren Labels (FR-12.2 bis FR-12.6). */
export default function Strichliste() {
  const { listId } = useLocalSearchParams<{ listId: string }>();

  return <TallyListScreen listId={listId ?? ''} />;
}
