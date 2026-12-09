import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, StyleSheet, View } from 'react-native';
import {
  Appbar,
  Button,
  Dialog,
  FAB,
  HelperText,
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

import { buildLabelRows, cleanTallyName, hasNameConflict, MAX_TALLY_NAME_LENGTH } from '../logic';
import {
  addTallyMark,
  createTallyLabel,
  deleteTallyLabel,
  deleteTallyList,
  removeLatestTallyMark,
  renameTallyLabel,
  renameTallyList,
  resetTallyLabel,
  tallyLabelsOfQuery,
  tallyListQuery,
  tallyMarksOfListQuery,
} from '../repository';
import { formatLast } from './format';

type Props = {
  listId: string;
};

/** Welcher Dialog gerade offen ist - nie zwei zugleich. */
type DialogState =
  | { kind: 'createLabel' }
  | { kind: 'renameLabel'; id: string; name: string }
  | { kind: 'resetLabel'; id: string; name: string; count: number }
  | { kind: 'deleteLabel'; id: string; name: string }
  | { kind: 'renameList' }
  | { kind: 'deleteList' }
  | null;

/**
 * Eine Strichliste mit ihren Labels (FR-12.2 bis FR-12.6).
 *
 * Jedes Label ist eine Karte: links Name, grosse Zahl und "zuletzt ... ·
 * diese Woche ...", rechts Minus und Plus. Plus ist der groessere Knopf und
 * sitzt aussen, wo der Daumen der rechten Hand ohnehin liegt; Minus daneben,
 * kleiner, weil man es seltener braucht und nicht aus Versehen treffen soll.
 *
 * Ein Tipp auf die linke Haelfte oeffnet den Verlauf. Umbenennen,
 * Zuruecksetzen und Loeschen stecken hinter dem Drei-Punkte-Knopf der Karte.
 */
export function TallyListScreen({ listId }: Props) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const keyboardHeight = useKeyboardHeight();
  const now = useNow();

  const listRows = useLiveQuery(tallyListQuery(listId), [listId]);
  const labelRows = useLiveQuery(tallyLabelsOfQuery(listId), [listId]);
  const markRows = useLiveQuery(tallyMarksOfListQuery(listId), [listId]);

  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [listMenuOpen, setListMenuOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const list = listRows.data?.[0];
  const labels = useMemo(() => labelRows.data ?? [], [labelRows.data]);
  const rows = useMemo(
    () => buildLabelRows(labels, markRows.data ?? [], now),
    [labels, markRows.data, now],
  );

  // Dublettenpruefung schon beim Tippen (FR-12.2): Der Knopf bleibt aus, und
  // darunter steht, warum - statt eines Fehlers nach dem Speichern.
  const cleaned = cleanTallyName(nameDraft);
  const isLabelDialog = dialog?.kind === 'createLabel' || dialog?.kind === 'renameLabel';
  const conflict =
    isLabelDialog &&
    cleaned !== null &&
    hasNameConflict(cleaned, labels, dialog.kind === 'renameLabel' ? dialog.id : undefined);

  const closeDialog = useCallback(() => setDialog(null), []);

  const tap = useCallback((labelId: string) => {
    // Kurzes Klopfen wie beim Abhaken (FR-12.3): Man soll den Strich spueren,
    // ohne hinzusehen.
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void addTallyMark(labelId);
  }, []);

  const untap = useCallback((labelId: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void removeLatestTallyMark(labelId);
  }, []);

  const saveName = useCallback(() => {
    const current = dialog;
    if (current === null || cleaned === null || conflict) {
      return;
    }
    setDialog(null);

    if (current.kind === 'createLabel') {
      void createTallyLabel(listId, cleaned).then((result) => {
        if (!result.ok) {
          setMessage(t('tallies.duplicate'));
        }
      });
    } else if (current.kind === 'renameLabel') {
      void renameTallyLabel(current.id, cleaned).then((result) => {
        if (!result.ok) {
          setMessage(t('tallies.duplicate'));
        }
      });
    } else if (current.kind === 'renameList') {
      void renameTallyList(listId, cleaned);
    }
  }, [cleaned, conflict, dialog, listId, t]);

  const confirm = useCallback(() => {
    const current = dialog;
    setDialog(null);

    if (current?.kind === 'resetLabel') {
      void resetTallyLabel(current.id);
    } else if (current?.kind === 'deleteLabel') {
      void deleteTallyLabel(current.id).then(() => {
        setMessage(t('tallies.labelDeleted', { name: current.name }));
      });
    } else if (current?.kind === 'deleteList') {
      // Erst zurueck, dann loeschen: Sonst zeichnet dieser Screen fuer einen
      // Augenblick "Diese Strichliste gibt es nicht mehr".
      goTo('/strichlisten');
      void deleteTallyList(listId);
    }
  }, [dialog, listId, t]);

  const openNameDialog = (state: Exclude<DialogState, null>, initial: string) => {
    setNameDraft(initial);
    setDialog(state);
  };

  // Der Dialog haengt im Portal und weiss nichts von der Tastatur (ADR-026).
  const dialogStyle = { marginBottom: keyboardHeight };

  const nameDialog =
    dialog?.kind === 'createLabel'
      ? {
          title: t('tallies.labelCreateTitle'),
          label: t('tallies.labelNameLabel'),
          placeholder: t('tallies.labelNamePlaceholder'),
          inputId: 'tally-label-name',
          confirmId: 'tally-label-create-confirm',
          confirm: t('tallies.createConfirm'),
        }
      : dialog?.kind === 'renameLabel'
        ? {
            title: t('tallies.labelRenameTitle'),
            label: t('tallies.labelNameLabel'),
            placeholder: undefined,
            inputId: 'tally-label-rename-input',
            confirmId: 'tally-label-rename-confirm',
            confirm: t('tallies.renameConfirm'),
          }
        : dialog?.kind === 'renameList'
          ? {
              title: t('tallies.renameTitle'),
              label: t('tallies.nameLabel'),
              placeholder: undefined,
              inputId: 'tally-list-rename-input',
              confirmId: 'tally-list-rename-confirm',
              confirm: t('tallies.renameConfirm'),
            }
          : null;

  const confirmDialog =
    dialog?.kind === 'resetLabel'
      ? {
          title: t('tallies.resetTitle', { name: dialog.name }),
          body: t('tallies.resetHint', { count: dialog.count }),
          confirm: t('tallies.resetConfirm'),
          confirmId: 'tally-label-reset-confirm',
        }
      : dialog?.kind === 'deleteLabel'
        ? {
            title: t('tallies.labelDeleteTitle', { name: dialog.name }),
            body: t('tallies.labelDeleteHint'),
            confirm: t('tallies.deleteConfirm'),
            confirmId: 'tally-label-delete-confirm',
          }
        : dialog?.kind === 'deleteList'
          ? {
              title: t('tallies.deleteTitle', { name: list?.name ?? '' }),
              body: t('tallies.deleteHint'),
              confirm: t('tallies.deleteConfirm'),
              confirmId: 'tally-list-delete-confirm',
            }
          : null;

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header elevated>
        {/* Benanntes Ziel statt router.back() (ADR-036). */}
        <Appbar.BackAction
          onPress={() => goTo('/strichlisten')}
          accessibilityLabel={t('tallies.back')}
          testID="tally-list-back"
        />
        <Appbar.Content title={list?.name ?? ''} />
        <Menu
          visible={listMenuOpen}
          onDismiss={() => setListMenuOpen(false)}
          anchor={
            <Appbar.Action
              icon="dots-vertical"
              onPress={() => setListMenuOpen(true)}
              accessibilityLabel={t('tallies.menu')}
              testID="tally-list-menu"
            />
          }
        >
          <Menu.Item
            leadingIcon="pencil"
            title={t('tallies.rename')}
            testID="tally-list-menu-rename"
            onPress={() => {
              setListMenuOpen(false);
              openNameDialog({ kind: 'renameList' }, list?.name ?? '');
            }}
          />
          <Menu.Item
            leadingIcon="delete-outline"
            title={t('tallies.delete')}
            testID="tally-list-menu-delete"
            onPress={() => {
              setListMenuOpen(false);
              setDialog({ kind: 'deleteList' });
            }}
          />
        </Menu>
      </Appbar.Header>

      {listRows.data !== undefined && list === undefined ? (
        <View style={styles.empty} testID="tally-list-gone">
          <Text variant="titleMedium" style={styles.emptyText}>
            {t('tallies.gone')}
          </Text>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(row) => row.id}
          testID="tally-labels"
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={Separator}
          renderItem={({ item }) => {
            const meta =
              item.count === 0
                ? formatLast(t, null, now)
                : `${formatLast(t, item.lastAt, now)} · ${t('tallies.thisWeek', { count: item.thisWeek })}`;

            return (
              <View style={[styles.card, { backgroundColor: theme.colors.elevation.level1 }]}>
                <TouchableRipple
                  onPress={() =>
                    router.push({ pathname: '/strich-verlauf', params: { labelId: item.id } })
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`${t('tallies.count', { name: item.name, count: item.count })}, ${meta}. ${t('tallies.history', { name: item.name })}`}
                  testID={`tally-label-${item.name}`}
                  style={styles.info}
                >
                  <View style={styles.infoBody}>
                    <Text variant="titleMedium" numberOfLines={2}>
                      {item.name}
                    </Text>
                    <Text
                      variant="displaySmall"
                      testID={`tally-count-${item.name}`}
                      style={[styles.count, { color: theme.colors.primary }]}
                    >
                      {item.count}
                    </Text>
                    <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                      {meta}
                    </Text>
                  </View>
                </TouchableRipple>

                <View style={styles.actions}>
                  <Menu
                    visible={menuFor === item.id}
                    onDismiss={() => setMenuFor(null)}
                    anchor={
                      <IconButton
                        icon="dots-vertical"
                        onPress={() => setMenuFor(item.id)}
                        accessibilityLabel={t('tallies.more', { name: item.name })}
                        testID={`tally-label-more-${item.name}`}
                        style={styles.more}
                      />
                    }
                  >
                    <Menu.Item
                      leadingIcon="pencil"
                      title={t('tallies.rename')}
                      testID="tally-label-menu-rename"
                      onPress={() => {
                        setMenuFor(null);
                        openNameDialog(
                          { kind: 'renameLabel', id: item.id, name: item.name },
                          item.name,
                        );
                      }}
                    />
                    <Menu.Item
                      leadingIcon="restore"
                      title={t('tallies.reset')}
                      testID="tally-label-menu-reset"
                      disabled={item.count === 0}
                      onPress={() => {
                        setMenuFor(null);
                        setDialog({
                          kind: 'resetLabel',
                          id: item.id,
                          name: item.name,
                          count: item.count,
                        });
                      }}
                    />
                    <Menu.Item
                      leadingIcon="delete-outline"
                      title={t('tallies.delete')}
                      testID="tally-label-menu-delete"
                      onPress={() => {
                        setMenuFor(null);
                        setDialog({ kind: 'deleteLabel', id: item.id, name: item.name });
                      }}
                    />
                  </Menu>

                  <View style={styles.buttons}>
                    <IconButton
                      icon="minus"
                      mode="outlined"
                      size={24}
                      disabled={item.count === 0}
                      onPress={() => untap(item.id)}
                      accessibilityLabel={t('tallies.remove', { name: item.name })}
                      testID={`tally-remove-${item.name}`}
                      style={styles.minus}
                    />
                    <IconButton
                      icon="plus"
                      mode="contained"
                      size={32}
                      iconColor={theme.colors.onPrimary}
                      containerColor={theme.colors.primary}
                      onPress={() => tap(item.id)}
                      accessibilityLabel={t('tallies.add', { name: item.name })}
                      testID={`tally-add-${item.name}`}
                      style={styles.plus}
                    />
                  </View>
                </View>
              </View>
            );
          }}
          ListEmptyComponent={
            labelRows.data === undefined ? null : (
              <View style={styles.empty} testID="tally-labels-empty">
                <Text variant="titleMedium" style={styles.emptyText}>
                  {t('tallies.labelsEmpty')}
                </Text>
                <Text
                  variant="bodyMedium"
                  style={[styles.emptyText, { color: theme.colors.onSurfaceVariant }]}
                >
                  {t('tallies.labelsEmptyHint')}
                </Text>
              </View>
            )
          }
        />
      )}

      {/* Orange wie jeder "Neu"-Knopf (ADR-049). */}
      <FAB
        icon="plus"
        label={t('tallies.labelCreate')}
        accessibilityLabel={t('tallies.labelCreate')}
        onPress={() => openNameDialog({ kind: 'createLabel' }, '')}
        testID="tally-label-create"
        color={theme.colors.onTertiaryContainer}
        style={[styles.fab, { backgroundColor: theme.colors.tertiaryContainer }]}
      />

      <Portal>
        <Dialog visible={nameDialog !== null} onDismiss={closeDialog} style={dialogStyle}>
          <Dialog.Title>{nameDialog?.title ?? ''}</Dialog.Title>
          <Dialog.Content>
            <TextInput
              mode="outlined"
              value={nameDraft}
              onChangeText={setNameDraft}
              label={nameDialog?.label}
              placeholder={nameDialog?.placeholder}
              maxLength={MAX_TALLY_NAME_LENGTH}
              error={conflict}
              testID={nameDialog?.inputId}
              onSubmitEditing={saveName}
            />
            <HelperText type="error" visible={conflict} testID="tally-name-duplicate">
              {t('tallies.duplicate')}
            </HelperText>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={closeDialog}>{t('common.cancel')}</Button>
            <Button
              onPress={saveName}
              disabled={cleaned === null || conflict}
              testID={nameDialog?.confirmId}
            >
              {nameDialog?.confirm ?? ''}
            </Button>
          </Dialog.Actions>
        </Dialog>

        {/* Zuruecksetzen und Loeschen fragen nach: Dafuer gibt es kein
            Rueckgaengig (FR-12.5). */}
        <Dialog visible={confirmDialog !== null} onDismiss={closeDialog}>
          <Dialog.Title>{confirmDialog?.title ?? ''}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{confirmDialog?.body ?? ''}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={closeDialog}>{t('common.cancel')}</Button>
            <Button onPress={confirm} testID={confirmDialog?.confirmId}>
              {confirmDialog?.confirm ?? ''}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <Snackbar
        visible={message !== null}
        onDismiss={() => setMessage(null)}
        duration={3000}
        testID="tally-snackbar"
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
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  // minWidth 0: Bei grosser Schrift bricht der Name um, statt die Knoepfe
  // aus der Karte zu schieben.
  info: {
    flex: 1,
    minWidth: 0,
  },
  infoBody: {
    padding: 12,
    gap: 2,
  },
  count: {
    fontVariant: ['tabular-nums'],
  },
  actions: {
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingVertical: 4,
    paddingRight: 8,
  },
  buttons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 8,
  },
  more: {
    margin: 0,
    width: 48,
    height: 48,
  },
  // Beide deutlich ueber 48 dp: Gezaehlt wird oft nebenbei, mit einer Hand.
  minus: {
    margin: 0,
    width: 52,
    height: 52,
  },
  plus: {
    margin: 0,
    width: 64,
    height: 64,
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
