import { Router } from 'express';
import inventoryController from '../controllers/inventory.controller';
import { Permission } from "../config/permissions";
import { authenticate as protect, requirePermission } from '../middleware/auth.middleware';

const router = Router();

// Tüm rotalar korumalı
router.use(protect);

// Category Routes
router.post('/categories', requirePermission(Permission.EQUIPMENT_CREATE), inventoryController.createCategory);
router.get('/categories', inventoryController.getCategories);
router.put('/categories/:id', requirePermission(Permission.EQUIPMENT_UPDATE), inventoryController.updateCategory);
router.delete('/categories/:id', requirePermission(Permission.EQUIPMENT_DELETE), inventoryController.deleteCategory);

// Location Routes
router.post('/locations', requirePermission(Permission.EQUIPMENT_CREATE), inventoryController.createLocation);
router.get('/locations', inventoryController.getLocations);

// Item (Equipment) Routes
router.post('/items', requirePermission(Permission.EQUIPMENT_CREATE), inventoryController.createItem.bind(inventoryController));
router.get('/items/:id', inventoryController.getItem.bind(inventoryController));
router.get('/items', inventoryController.getItems);

// Operations Routes
router.post('/assign-to-project', requirePermission(Permission.EQUIPMENT_UPDATE), inventoryController.assignToProject.bind(inventoryController));
router.post('/return-to-warehouse', requirePermission(Permission.EQUIPMENT_UPDATE), inventoryController.returnToWarehouse.bind(inventoryController));
router.post('/items/:id/maintenance', requirePermission(Permission.EQUIPMENT_UPDATE), inventoryController.sendToMaintenance.bind(inventoryController));

// History Route
router.get('/history/:id', inventoryController.getHistory);

// Update Item Route
router.put('/items/:id', requirePermission(Permission.EQUIPMENT_UPDATE), inventoryController.updateItem.bind(inventoryController));

// Delete Item Route
router.delete('/items/:id', requirePermission(Permission.EQUIPMENT_DELETE), inventoryController.deleteItem.bind(inventoryController));

export default router;
