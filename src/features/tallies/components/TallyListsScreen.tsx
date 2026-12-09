import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, StyleSheet, View } from 'react-native';
import {
  Appbar,
  Button,
  Dialog,
  FAB,
  IconButton,
  Menu,
  Portal,
  Snackbar,
  Text,
  TextInput,
  TouchableRipple,
} from 'react-native-paper';

import { goTo } from '@/lib/navigation';
import { useKeyboardHeight } from '@/lib/useKeyboardHeight';
import { useNow } from '@/lib/useNow';
import { useAppTheme } from '@/theme';

import { buildTallyListCards, cleanTallyName, MAX_TALLY_NAME_LENGTH } from '../logic';
import {
  createTallyList,
  deleteTallyList,
  renameTallyList,
  tallyLabelOwnersQuery,
  tallyListsQuery,
  tallyMarkTotalsQuery,
} from '../repository';
import { formatLast } from './format';

/**
 * Uebersicht der Strichlisten (FR-12.1, ADR-051).
 *
 * Aufgebaut wie die Listen-Uebersicht, damit nichts neu zu lernen ist: Karten,
 * Drei-Punkte-Menue fuer Umbenennen und Loeschen, ein oranger Knopf fuer
 * "Neu". Jede Karte nennt, wie viele Labels und Striche darin sind und wann
 * zuletzt gezaehlt wurde - so findet man die richtige, ohne sie zu oeffnen.
 */
export function TallyListsScreen() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const keyboardHeight = useKeyboardHeight();
  const now = useNow();

  // Drei Abfragen fuer alle Karten zusammen, nicht je Karte.
  const listRows = useLiveQuery(tallyListsQuery());
  const ownerRows = useLiveQuery(tallyLabelOwnersQuery());
  const totalRows = useLiveQuery(tallyMarkTotalsQuery());

  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [renameFor, setRenameFor] = useState<{ id: string; name: string } | null>(null);
  const [deleteFor, setDeleteFor] = useState<{ id: string; name: string } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const cards = useMemo(
    () => buildTallyListCards(listRows.data ?? [], ownerRows.data ?? [], totalRows.data ?? []),
    [listRows.data, ownerRows.data, totalRows.data],
  );

  const open = useCallback((id: string) => {
    router.push({ pathname: '/strichliste', params: { listId: id } });
  }, []);

  const create = useCallback(() => {
    const name = cleanTallyName(nameDraft);
    setCreateOpen(false);
    if (name === null) {
      return;
    }
    // Gleich hinein: Eine neue Strichliste ohne Labels ist noch nichts wert,
    // der naechste Schritt ist immer das erste Label.
    void createTallyList(name).then(open);
  }, [nameDraft, open]);

  const rename = useCallback(() => {
    const name = cleanTallyName(nameDraft);
    const target = renameFor;
    setRenameFor(null);
    if (name === null || target === null) {
      return;
    }
    void renameTallyList(target.id, name);
  }, [nameDraft, renameFor]);

  const remove = useCallback(() => {
    const target = deleteFor;
    setDeleteFor(null);
    if (target === null) {
      return;
    }
    void deleteTallyList(target.id).then(() => {
      setMessage(t('tallies.deleted', { name: target.name }));
    });
  }, [deleteFor, t]);

  // Der Dialog haengt im Portal und weiss nichts von der Tastatur (ADR-026).
  const dialogStyle = { marginBottom: keyboardHeight };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header elevated>
        {/* Benanntes Ziel statt router.back() (ADR-036). */}
        <Appbar.BackAction
          onPress={() => goTo('/listen')}
          accessibilityLabel={t('tallies.back')}
          testID="tallies-back"
        />
        <Appbar.Content title={t('tallies.title')} />
      </Appbar.Header>

      <FlatList
        data={cards}
        keyExtractor={(card) => card.id}
        testID="tally-lists"
        contentContainerStyle={styles.listContent}
        ItemSeparatorComponent={Separator}
        renderItem={({ item }) => (
          <View style={[styles.card, { backgroundColor: theme.colors.elevation.level1 }]}>
            <TouchableRipple
              onPress={() => open(item.id)}
              accessibilityRole="button"
              accessibilityLabel={t('tallies.open', { name: item.name })}
              testID={`tally-list-${item.name}`}
              style={styles.cardPress}
            >
              <View style={styles.cardBody}>
                <View style={styles.cardHeader}>
                  <Text variant="titleMedium" numberOfLines={1} style={styles.cardTitle}>
                    {item.name}
                  </Text>
                  <Menu
                    visible={menuFor === item.id}
                    onDismiss={() => setMenuFor(null)}
                    anchor={
                      <IconButton
                        icon="dots-vertical"
                        onPress={() => setMenuFor(item.id)}
                        accessibilityLabel={t('tallies.more', { name: item.name })}
                        testID={`tally-more-${item.name}`}
                        style={styles.more}
                      />
                    }
                  >
                    <Menu.Item
                      leadingIcon="pencil"
                      title={t('tallies.rename')}
                      testID="tally-menu-rename"
                      onPress={() => {
                        setMenuFor(null);
                        setNameDraft(item.name);
                        setRenameFor({ id: item.id, name: item.name });
                      }}
                    />
                    <Menu.Item
                      leadingIcon="delete-outline"
                      title={t('tallies.delete')}
                      testID="tally-menu-delete"
                      onPress={() => {
                        setMenuFor(null);
                        setDeleteFor({ id: item.id, name: item.name });
                      }}
                    />
                  </Menu>
                </View>
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  {`${t('tallies.labels', { count: item.labelCount })} · ${t('tallies.marks', { count: item.markCount })}`}
                </Text>
                {item.markCount > 0 ? (
                  <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                    {formatLast(t, item.lastAt, now)}
                  </Text>
                ) : null}
              </View>
            </TouchableRipple>
          </View>
        )}
        ListEmptyComponent={
          <View style={styles.empty} testID="tally-lists-empty">
            <Text variant="titleMedium" style={styles.emptyText}>
              {t('tallies.empty')}
            </Text>
            <Text
              variant="bodyMedium"
              style={[styles.emptyText, { color: theme.colors.onSurfaceVariant }]}
            >
              {t('tallies.emptyHint')}
            </Text>
          </View>
        }
      />

      {/* Orange wie jeder "Neu"-Knopf (ADR-049). */}
      <FAB
        icon="plus"
        label={t('tallies.create')}
        accessibilityLabel={t('tallies.create')}
        onPress={() => {
          setNameDraft('');
          setCreateOpen(true);
        }}
        testID="tally-list-create"
        color={theme.colors.onTertiaryContainer}
        style={[styles.fab, { backgroundColor: theme.colors.tertiaryContainer }]}
      />

      <Portal>
        <Dialog visible={createOpen} onDismiss={() => setCreateOpen(false)} style={dialogStyle}>
          <Dialog.Title>{t('tallies.createTitle')}</Dialog.Title>
          <Dialog.Content>
            <TextInput
              mode="outlined"
              value={nameDraft}
              onChangeText={setNameDraft}
              label={t('tallies.nameLabel')}
              placeholder={t('tallies.namePlaceholder')}
              maxLength={MAX_TALLY_NAME_LENGTH}
              testID="tally-list-name"
              onSubmitEditing={create}
            />
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setCreateOpen(false)}>{t('common.cancel')}</Button>
            <Button onPress={create} testID="tally-list-create-confirm">
              {t('tallies.createConfirm')}
            </Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog
          visible={renameFor !== null}
          onDismiss={() => setRenameFor(null)}
          style={dialogStyle}
        >
          <Dialog.Title>{t('tallies.renameTitle')}</Dialog.Title>
          <Dialog.Content>
            <TextInput
              mode="outlined"
              value={nameDraft}
              onChangeText={setNameDraft}
              label={t('tallies.nameLabel')}
              maxLength={MAX_TALLY_NAME_LENGTH}
              testID="tally-list-rename-input"
              onSubmitEditing={rename}
            />
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setRenameFor(null)}>{t('common.cancel')}</Button>
            <Button onPress={rename} testID="tally-list-rename-confirm">
              {t('tallies.renameConfirm')}
            </Button>
          </Dialog.Actions>
        </Dialog>

        {/* Loeschen fragt nach: Es nimmt alle Labels und Striche mit, und dafuer
            gibt es kein Rueckgaengig. */}
        <Dialog visible={deleteFor !== null} onDismiss={() => setDeleteFor(null)}>
          <Dialog.Title>{t('tallies.deleteTitle', { name: deleteFor?.name ?? '' })}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('tallies.deleteHint')}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setDeleteFor(null)}>{t('common.cancel')}</Button>
            <Button onPress={remove} testID="tally-list-delete-confirm">
              {t('tallies.deleteConfirm')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <Snackbar
        visible={message !== null}
        onDismiss={() => setMessage(null)}
        duration={3000}
        testID="tallies-snackbar"
      >
        {message ?? ''}
      </Snackbar>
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
    // Platz, damit die letzte Karte nicht unter dem FAB verschwindet.
    paddingBottom: 96,
  },
  separator: {
    height: 10,
  },
  card: {
    borderRadius: 18,
    overflow: 'hidden',
  },
  cardPress: {
    padding: 12,
  },
  cardBody: {
    gap: 4,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    flex: 1,
  },
  more: {
    margin: 0,
    width: 48,
    height: 48,
  },
  empty: {
    paddingHorizontal: 32,
    paddingTop: 64,
    gap: 8,
  },
  emptyText: {
    textAlign: 'center',
  },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 24,
  },
});
