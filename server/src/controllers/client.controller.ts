import { Request, Response } from 'express';
import mongoose from 'mongoose';
import Client from '../models/Client';
import Project from '../models/Project';

function clientFields(body: Record<string, unknown>) {
  const fields = ['name', 'email', 'phone', 'company', 'address', 'contacts', 'contactPerson', 'industry', 'status', 'notes', 'taxNumber', 'taxOffice', 'website', 'city', 'district', 'country'];
  const data = Object.fromEntries(fields.filter(key => body[key] !== undefined).map(key => [key, body[key]]));
  if (body.companyName !== undefined) data.company = body.companyName;
  if (data.status === 'Aktif') data.status = 'Active';
  if (data.status === 'Pasif') data.status = 'Inactive';
  return data;
}


export const getClients = async (req: Request, res: Response) => {
  try {
    const clients = await Client.find().sort({ createdAt: -1 });
    const counts = await Project.aggregate([{ $group: { _id: '$client', count: { $sum: 1 } } }]);
    const countMap = new Map(counts.map(row => [String(row._id), row.count]));
    res.json({
      clients: clients.map(client => ({ ...client.toJSON(), companyName: client.company, projectCount: countMap.get(String(client._id)) || 0 })),
      total: clients.length,
      page: 1,
      totalPages: 1
    });
  } catch (error) {
    res.status(500).json({ message: 'Müşteriler getirilemedi', error });
  }
};

export const getClientById = async (req: Request, res: Response) => {
  try {
    const client = await Client.findById(req.params.id);
    if (!client) return res.status(404).json({ message: 'Müşteri bulunamadı' });
    res.json({ ...client.toJSON(), companyName: client.company, projectCount: await Project.countDocuments({ client: client._id }) });
  } catch (error) {
    res.status(500).json({ message: 'Sunucu hatası', error });
  }
};

export const createClient = async (req: Request, res: Response) => {
  try {
    const client = await Client.create(clientFields(req.body));
    res.status(201).json(client);
  } catch (error) {
    res.status(400).json({ message: 'Oluşturma hatası', error });
  }
};

export const updateClient = async (req: Request, res: Response) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Geçersiz müşteri ID' });
    }

    // Prevent updating immutable fields
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const updateData = clientFields(req.body);

    const client = await Client.findByIdAndUpdate(req.params.id, updateData, { returnDocument: 'after', runValidators: true });
    if (!client) return res.status(404).json({ message: 'Müşteri bulunamadı' });
    res.json(client);
  } catch (error) {
    res.status(400).json({ message: 'Güncelleme hatası', error });
  }
};

export const deleteClient = async (req: Request, res: Response) => {
  try {
    if (await Project.exists({ client: req.params.id })) return res.status(409).json({ message: 'Projeleri bulunan müşteri silinemez. Önce projelerin müşterisini değiştirin.' });
    const client = await Client.findByIdAndDelete(req.params.id);
    if (!client) return res.status(404).json({ message: 'Müşteri bulunamadı' });
    res.json({ message: 'Müşteri silindi' });
  } catch (error) {
    res.status(500).json({ message: 'Silme hatası', error });
  }
};
