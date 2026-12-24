import axiosInstance from './api/axios';

export interface CaseItem {
    equipment: any; // Mongoose obj populates this, on creation it's just the ID string
    quantity: number;
    awaitingReturn?: boolean;
    assignment?: string;
    returned?: number;
    damaged?: number;
    missing?: number;
}

export interface Case {
    _id: string;
    name: string;
    description?: string;
    project?: any;
    items: CaseItem[];
    __v: number;
    status: 'PENDING' | 'PROCESSED' | 'RETURN_PENDING' | 'RETURNED' | 'EXCEPTION';
    qrCode: string;
    createdAt: string;
    updatedAt: string;
    createdBy?: any;
}

export const createCase = async (caseData: {
    name: string;
    description?: string;
    project?: string;
    items: { equipment: string; quantity: number }[];
}): Promise<Case> => {
    const response = await axiosInstance.post('/cases', caseData);
    return response.data.case;
};

export const updateCase = async (id: string, data: Parameters<typeof createCase>[0]): Promise<Case> => {
    const response = await axiosInstance.put('/cases/' + id, data);
    return response.data.case;
};

export const deleteCase = async (id: string): Promise<void> => {
    await axiosInstance.delete('/cases/' + id);
};

export const getCases = async (): Promise<Case[]> => {
    const response = await axiosInstance.get('/cases');
    return response.data.cases;
};

export const getCaseById = async (id: string): Promise<Case> => {
    const response = await axiosInstance.get(`/cases/${id}`);
    return response.data.case;
};

export const processCaseQR = async (qrCode: string, expectedUpdatedAt: string): Promise<Case> => {
    const response = await axiosInstance.post('/cases/process-qr', { qrCode, expectedUpdatedAt });
    return response.data.case;
};

export type ReceiptCounts = { returned: number; damaged: number; missing: number };

export const outstanding = (item: CaseItem) =>
    item.quantity - (item.returned || 0) - (item.damaged || 0) - (item.missing || 0);

export const receiveCase = async (box: Case, items: (ReceiptCounts & { assignment: string })[]): Promise<Case> => {
    const response = await axiosInstance.post('/cases/receive', {
        qrCode: box.qrCode, expectedUpdatedAt: box.updatedAt, expectedVersion: box.__v, items,
    });
    return response.data.case;
};
