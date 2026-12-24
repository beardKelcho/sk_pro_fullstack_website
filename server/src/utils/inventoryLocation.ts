export type InventoryRelations = {
    location?: { _id: unknown; name: string; type?: string } | null;
    currentProject?: { _id: unknown; name: string; location?: string } | null;
};

export function withDisplayLocation<T extends InventoryRelations & { status: string }>(item: T) {
    if (['IN_USE', 'RETURN_PENDING'].includes(item.status) && item.currentProject) {
        const { _id, location, name } = item.currentProject;
        return { ...item, location: { _id, name: location || name, type: 'PROJECT' } };
    }
    if (item.status === 'AVAILABLE' && !item.location) {
        return { ...item, location: { _id: 'warehouse', name: 'Ana Depo', type: 'WAREHOUSE' } };
    }
    return item;
}
