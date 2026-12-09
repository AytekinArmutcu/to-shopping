import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, StyleSheet, View } from 'react-native';
import { Appbar, Text } from 'react-native-paper';

import { goTo } from '@/lib/navigation';
import { useNow } from '@/lib/useNow';
import { useAppTheme } from '@/theme';

import { formatClock, groupMarksByDay, labelStats } from '../logic';
import { tallyLabelQuery, tallyMarksOfLabelQuery } from '../repository';
import { formatDay } from './format';

type Props = {
  labelId: string;
};

/**
 * Verlauf eines Labels (FR-12.7): Tage mit Strichen, neuester Tag zuerst,
 * darunter die Uhrzeiten.
 *
 * Nur zum Nachsehen. Korrigiert wird auf der Strichliste mit Minus - einen
 * beliebigen Strich mitten im Verlauf zu loeschen, war nicht gewuenscht und
 * waere ein zweiter Weg fuer dieselbe Sache (ADR-051).
 */
export function TallyHistoryScreen({ labelId }: Props) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const now = useNow();

  const labelRows = useLiveQuery(tallyLabelQuery(labelId), [labelId]);
  const markRows = useLiveQuery(tallyMarksOfLabelQuery(labelId), [labelId]);

  const label = labelRows.data?.[0];
  const times = useMemo(() => (markRows.data ?? []).map((row) => row.createdAt), [markRows.data]);
  const days = useMemo(() => groupMarksByDay(times, now), [times, now]);
  const stats = useMemo(() => labelStats(times, now), [times, now]);

  const back = () => {
    // Benanntes Ziel statt router.back() (ADR-036): zur Strichliste des
    // Labels, oder zur Uebersicht, falls es das Label nicht mehr gibt.
    if (label) {
      goTo({ pathname: '/strichliste', params: { listId: label.listId } });
    } else {
      goTo('/strichlisten');
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header elevated>
        <Appbar.BackAction
          onPress={back}
          accessibilityLabel={t('tallies.backToList')}
          testID="tally-history-back"
        />
        <Appbar.Content title={label?.name ?? ''} />
      </Appbar.Header>

      <FlatList
        data={days}
        keyExtractor={(day) => String(day.dayStart)}
        testID="tally-history"
        contentContainerStyle={styles.listContent}
        ItemSeparatorComponent={Separator}
        ListHeaderComponent={
          days.length > 0 ? (
            <Text variant="titleMedium" style={styles.summary} testID="tally-history-summary">
              {t('tallies.historySummary', { total: stats.count, week: stats.thisWeek })}
            </Text>
          ) : null
        }
        renderItem={({ item }) => (
          <View
            style={[styles.day, { backgroundColor: theme.colors.elevation.level1 }]}
            testID={item.kind === 'today' ? 'tally-day-today' : `tally-day-${item.dayStart}`}
            // Ein Tag ist fuer den Screenreader ein Satz, nicht drei Teile.
            accessible
          >
            <View style={styles.dayHeader}>
              <Text variant="titleMedium" style={styles.dayTitle}>
                {formatDay(t, item)}
              </Text>
              <Text variant="titleMedium" style={{ color: theme.colors.primary }}>
                {t('tallies.marks', { count: item.count })}
              </Text>
            </View>
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              {item.times.map(formatClock).join(' · ')}
            </Text>
          </View>
        )}
        ListEmptyComponent={
          markRows.data === undefined ? null : (
            <View style={styles.empty} testID="tally-history-empty">
              <Text variant="titleMedium" style={styles.emptyText}>
                {t('tallies.historyEmpty')}
              </Text>
              <Text
                variant="bodyMedium"
                style={[styles.emptyText, { color: theme.colors.onSurfaceVariant }]}
              >
                {t('tallies.historyEmptyHint')}
              </Text>
            </View>
          )
        }
      />
    </View>
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
  },
  summary: {
    paddingBottom: 12,
  },
  separator: {
    height: 10,
  },
  day: {
    borderRadius: 18,
    padding: 16,
    gap: 4,
  },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  dayTitle: {
    flex: 1,
  },
  empty: {
    paddingHorizontal: 32,
    paddingTop: 64,
    gap: 8,
  },
  emptyText: {
    textAlign: 'center',
  },
});
