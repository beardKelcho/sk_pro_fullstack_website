import { canEdit } from '../auth/editPermissions';
import { useAuth } from '../auth/AuthContext';
import { isOnline } from '../services/offlineService';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { getEquipment, getEquipmentById, updateEquipment, Equipment, EquipmentResponse } from '../api/equipment';
import { PrimaryButton } from '../components/PrimaryButton';

export const EquipmentScreen: React.FC = () => {
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const { user } = useAuth();
  const editable = canEdit(user, 'equipment:update');
  const pendingPage = React.useRef(false);
  const latest = React.useRef(0);
  const detailRequest = React.useRef(0);
  const saving = React.useRef(false);
  const closeDetails = () => {
    if (saving.current) return;
    detailRequest.current++;
    setModalVisible(false);
  };
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedEquipment, setSelectedEquipment] = useState<Equipment | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const appliedSearch = React.useRef('');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);

  const loadEquipment = async (pageNum: number = 1, append: boolean = false) => {
    if (append && pendingPage.current) return;
    pendingPage.current = true;
    const request = ++latest.current;
    try {
      setError(null);
      const params: NonNullable<Parameters<typeof getEquipment>[0]> = { page: pageNum, limit: 20, sort: 'name' };
      const search = append ? appliedSearch.current : searchQuery.trim();
      if (search) params.search = search;
      const data: EquipmentResponse = await getEquipment(params);
      if (request !== latest.current) return;
      appliedSearch.current = search;
      setPage(pageNum);
      if (append) {
        setEquipment((prev) => [...prev, ...data.equipment]);
      } else {
        setEquipment(data.equipment);
      }
      setHasMore(data.page < data.totalPages);
    } catch (err: unknown) {
      if (request !== latest.current) return;
      setHasMore(false);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      setError((err as any).response?.data?.message || (err instanceof Error ? err.message : 'Ekipmanlar yüklenemedi'));
    } finally {
      if (request === latest.current) {
        pendingPage.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    }
  };

  const handleRefresh = () => {
    setRefreshing(true);
    loadEquipment(1, false);
  };

  const handleSearch = () => {
    loadEquipment(1, false);
  };

  const loadMore = () => {
    if (!loading && hasMore) {
      const nextPage = page + 1;
      loadEquipment(nextPage, true);
    }
  };

  const handleEquipmentPress = async (equipmentId: string) => {
    const request = ++detailRequest.current;
    setError(null);
    try {
      const online = await isOnline();
      if (request !== detailRequest.current) return;
      if (!online) {
        const cached = equipment.find(item => item._id === equipmentId);
        if (cached) {
          setSelectedEquipment(cached);
          setModalVisible(true);
          return;
        }
      }
      const response = await getEquipmentById(equipmentId);
      if (request !== detailRequest.current) return;
      setSelectedEquipment(response.equipment);
      setModalVisible(true);
    } catch (err: unknown) {
      if (request !== detailRequest.current) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      setError((err as any).response?.data?.message || (err instanceof Error ? err.message : 'Ekipman detayları yüklenemedi'));
    }
  };

  const handleStatusUpdate = async (equipmentId: string, newStatus: Equipment['status']) => {
    if (!editable || saving.current) return;
    saving.current = true;
    setUpdating(true);
    try {
      await updateEquipment(equipmentId, { status: newStatus });
      setEquipment((prev) => prev.map((e) => (e._id === equipmentId ? { ...e, status: newStatus } : e)));
      if (selectedEquipment?._id === equipmentId) {
        setSelectedEquipment({ ...selectedEquipment, status: newStatus });
      }
      setModalVisible(false);
    } catch (err: unknown) {
      if (err instanceof Error && 'code' in err && err.code === 'OFFLINE_QUEUED') {
        setModalVisible(false);
        Alert.alert('Gönderim bekliyor', err.message);
      } else {
        const response = (err as { response?: { data?: { message?: string } } }).response;
        Alert.alert('Güncelleme başarısız', response?.data?.message || 'Lütfen tekrar deneyin.');
      }
    } finally {
      saving.current = false;
      setUpdating(false);
    }
  };

  useEffect(() => {
    loadEquipment();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const getStatusColor = (status: Equipment['status']) => {
    switch (status) {
      case 'AVAILABLE':
        return '#00C49F';
      case 'RETURN_PENDING':
        return '#B45309';
      case 'IN_USE':
        return '#0066CC';
      case 'MAINTENANCE':
        return '#FFA500';
      case 'RETIRED':
        return '#FF6B6B';
      default:
        return '#9FB2C8';
    }
  };

  const getStatusLabel = (status: Equipment['status']) => {
    switch (status) {
      case 'AVAILABLE':
        return 'Müsait';
      case 'RETURN_PENDING':
        return 'İade bekliyor';
      case 'IN_USE':
        return 'Kullanımda';
      case 'MAINTENANCE':
        return 'Bakımda';
      case 'RETIRED':
        return 'Kullanım dışı';
      case 'MISSING':
        return 'Kayıp';
      default:
        return status;
    }
  };

  const renderEquipmentItem = ({ item }: { item: Equipment }) => (
    <TouchableOpacity style={styles.equipmentCard} onPress={() => handleEquipmentPress(item._id)}>
      <View style={styles.equipmentHeader}>
        <Text style={styles.equipmentName} numberOfLines={1}>
          {item.name}
        </Text>
        <View style={[styles.statusBadge, { backgroundColor: getStatusColor(item.status) }]}>
          <Text style={styles.statusText}>{item.status === 'AVAILABLE' && item.quantity === 0 ? 'Stokta yok' : getStatusLabel(item.status)}</Text>
        </View>
      </View>
      {item.trackingType === 'BULK' && <Text style={styles.equipmentType}>{item.quantity} adet</Text>}
      {item.type && <Text style={styles.equipmentType}>{item.type}</Text>}
      {item.model && <Text style={styles.equipmentModel}>Model: {item.model}</Text>}
      {item.serialNumber && <Text style={styles.equipmentSerial}>Seri: {item.serialNumber}</Text>}
      {item.location && <Text style={styles.equipmentLocation}>📍 {item.location}</Text>}
    </TouchableOpacity>
  );

  if (loading && equipment.length === 0) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Ekipmanlar</Text>
        <View style={styles.centerContent}>
          <ActivityIndicator size="large" color="#00C49F" />
          <Text style={styles.loadingText}>Yükleniyor...</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Ekipmanlar</Text>

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          placeholder="Ara..."
          placeholderTextColor="#9FB2C8"
          value={searchQuery}
          onChangeText={setSearchQuery}
          onSubmitEditing={handleSearch}
        />
        <PrimaryButton label="Ara" onPress={handleSearch} style={styles.searchButton} />
      </View>

      {error && <Text style={styles.errorText}>{error}</Text>}
      <FlatList
        data={equipment}
        renderItem={renderEquipmentItem}
        keyExtractor={(item) => item._id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor="#00C49F" />}
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        ListEmptyComponent={
          <View style={styles.centerContent}>
            <Text style={styles.emptyText}>Ekipman bulunamadı</Text>
          </View>
        }
        contentContainerStyle={equipment.length === 0 ? { flex: 1 } : { paddingBottom: 20 }}
      />

      {/* Equipment Detail Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent onRequestClose={closeDetails}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <ScrollView>
              <Text style={styles.modalTitle}>{selectedEquipment?.name}</Text>
              <View style={styles.modalInfo}>
                <Text style={styles.modalLabel}>Tip:</Text>
                <Text style={styles.modalValue}>{selectedEquipment?.type || '—'}</Text>
              </View>
              {selectedEquipment?.model && (
                <View style={styles.modalInfo}>
                  <Text style={styles.modalLabel}>Model:</Text>
                  <Text style={styles.modalValue}>{selectedEquipment.model}</Text>
                </View>
              )}
              {selectedEquipment?.serialNumber && (
                <View style={styles.modalInfo}>
                  <Text style={styles.modalLabel}>Seri No:</Text>
                  <Text style={styles.modalValue}>{selectedEquipment.serialNumber}</Text>
                </View>
              )}
              <View style={styles.modalInfo}>
                <Text style={styles.modalLabel}>Durum:</Text>
                <Text style={[styles.modalValue, { color: getStatusColor(selectedEquipment?.status || 'AVAILABLE') }]}>
                  {selectedEquipment?.status === 'AVAILABLE' && selectedEquipment.quantity === 0
                    ? 'Stokta yok' : selectedEquipment ? getStatusLabel(selectedEquipment.status) : '—'}
                </Text>
              </View>
              {selectedEquipment?.trackingType === 'BULK' && (
                <View style={styles.modalInfo}>
                  <Text style={styles.modalLabel}>Miktar:</Text>
                  <Text style={styles.modalValue}>{selectedEquipment.quantity} adet</Text>
                </View>
              )}
              {selectedEquipment?.location && (
                <View style={styles.modalInfo}>
                  <Text style={styles.modalLabel}>Konum:</Text>
                  <Text style={styles.modalValue}>{selectedEquipment.location}</Text>
                </View>
              )}
              {selectedEquipment?.responsibleUser && (
                <View style={styles.modalInfo}>
                  <Text style={styles.modalLabel}>Sorumlu:</Text>
                  <Text style={styles.modalValue}>{selectedEquipment.responsibleUser.name}</Text>
                </View>
              )}
              {selectedEquipment?.currentProject && (
                <View style={styles.modalInfo}>
                  <Text style={styles.modalLabel}>Proje:</Text>
                  <Text style={styles.modalValue}>{selectedEquipment.currentProject.name}</Text>
                </View>
              )}
              {selectedEquipment?.notes && (
                <View style={styles.modalInfo}>
                  <Text style={styles.modalLabel}>Notlar:</Text>
                  <Text style={styles.modalValue}>{selectedEquipment.notes}</Text>
                </View>
              )}

              {editable ? <>
              <Text style={styles.modalSectionTitle}>Durum Güncelle</Text>
              {['IN_USE', 'RETURN_PENDING'].includes(selectedEquipment?.status || '') && <Text style={styles.modalValue}>Projeye atama ve iade işlemlerini yönetim panelindeki envanter ekranından yapın.</Text>}
              {selectedEquipment?.status === 'MAINTENANCE' && <Text style={styles.modalValue}>Ekipmanı müsait yapmak için yönetim panelinden bakım kaydını tamamlayın.</Text>}
              <View style={styles.statusButtons}>
                {(selectedEquipment?.status === 'RETIRED' || selectedEquipment?.status === 'MISSING') && (
                  <PrimaryButton
                    label="Müsait"
                    onPress={() => selectedEquipment && handleStatusUpdate(selectedEquipment._id, 'AVAILABLE')}
                    style={[styles.statusButton, { backgroundColor: '#00C49F' }]}
                    disabled={updating}
                  />
                )}
                {selectedEquipment?.status === 'AVAILABLE' && selectedEquipment.quantity > 0 && (
                  <PrimaryButton
                    label="Bakımda"
                    onPress={() => selectedEquipment && handleStatusUpdate(selectedEquipment._id, 'MAINTENANCE')}
                    style={[styles.statusButton, { backgroundColor: '#FFA500' }]}
                    disabled={updating}
                  />
                )}
                {selectedEquipment?.status === 'AVAILABLE' && selectedEquipment.quantity > 0 && (
                  <PrimaryButton
                    label="Kullanım dışı"
                    onPress={() => selectedEquipment && handleStatusUpdate(selectedEquipment._id, 'RETIRED')}
                    style={[styles.statusButton, { backgroundColor: '#FF6B6B' }]}
                    disabled={updating}
                  />
                )}
              </View>
              </> : <Text style={styles.modalValue}>Bu kaydı yalnızca görüntüleyebilirsiniz.</Text>}
              {updating && <ActivityIndicator color="#00C49F" style={{ marginTop: 12 }} />}
            </ScrollView>
            <PrimaryButton
              label="Kapat"
              onPress={closeDetails}
              disabled={updating}
              style={{ marginTop: 16, backgroundColor: '#1B2A44' }}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20, paddingTop: 28 },
  title: { color: '#fff', fontSize: 22, fontWeight: '800', marginBottom: 16 },
  centerContent: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { color: '#9FB2C8', marginTop: 12 },
  errorText: { color: '#FF6B6B', marginBottom: 12 },
  emptyText: { color: '#9FB2C8', fontSize: 14 },
  searchContainer: { flexDirection: 'row', marginBottom: 16, gap: 8 },
  searchInput: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    borderRadius: 12,
    padding: 12,
    color: '#fff',
    fontSize: 14,
  },
  searchButton: { paddingHorizontal: 20 },
  equipmentCard: {
    borderRadius: 18,
    padding: 16,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    marginBottom: 12,
  },
  equipmentHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  equipmentName: { color: '#fff', fontSize: 16, fontWeight: '700', flex: 1, marginRight: 8 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  statusText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  equipmentType: { color: '#CFE0F5', fontSize: 13, marginBottom: 4 },
  equipmentModel: { color: '#9FB2C8', fontSize: 12, marginBottom: 4 },
  equipmentSerial: { color: '#9FB2C8', fontSize: 12, marginBottom: 4 },
  equipmentLocation: { color: '#9FB2C8', fontSize: 12, marginTop: 4 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#0F172A',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '80%',
  },
  modalTitle: { color: '#fff', fontSize: 20, fontWeight: '800', marginBottom: 12 },
  modalInfo: { flexDirection: 'row', marginBottom: 12 },
  modalLabel: { color: '#9FB2C8', fontSize: 14, width: 100 },
  modalValue: { color: '#fff', fontSize: 14, flex: 1 },
  modalSectionTitle: { color: '#fff', fontSize: 16, fontWeight: '700', marginTop: 16, marginBottom: 12 },
  statusButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statusButton: { flex: 1, minWidth: '45%' },
});

