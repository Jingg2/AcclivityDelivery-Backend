const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');

const app = express();
const PORT = process.env.PORT || 10000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Database configuration
const dbConfig = {
    host: 'centerbeam.proxy.rlwy.net',
    port: '46565',
    user: 'root',
    password: 'HZqtjFWFAoTHsFoQeRqIUUShbaVeJzth',
    database: 'railway',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
};

// Create connection pool
const pool = mysql.createPool(dbConfig);

// Test database connection
async function testConnection() {
    try {
        const connection = await pool.getConnection();
        console.log('✓ Database connected successfully');
        connection.release();
    } catch (error) {
        console.error('✗ Database connection failed:', error.message);
        process.exit(1);
    }
}

// Initialize database connection
testConnection();

// Helper function to format address
function formatAddress(order) {
    let address = '';
    if (order.street) address += order.street;
    if (order.barangay) address += (address ? ', ' : '') + order.barangay;
    if (order.city) address += (address ? ', ' : '') + order.city;
    if (order.province) address += (address ? ', ' : '') + order.province;
    if (order.postal_code) address += (address ? ' ' : '') + order.postal_code;
    
    return address || 'No address provided';
}

// Helper function to map order status
function mapOrderStatus(orderStatus) {
    switch (orderStatus) {
        case 'shipped':
        case 'out_for_delivery':
            return 'pending';
        case 'delivered':
            return 'completed';
        default:
            return 'pending';
    }
}

// Helper function to map delivery_orders.delivery_status to app status
function mapDeliveryStatusApp(deliveryStatus, orderStatus) {
    // Priority: delivery_status from delivery_orders table, fallback to order_status
    const status = deliveryStatus || orderStatus;
    
    switch (status) {
        case 'pending':
            return 'pending';
        case 'processing':
            return 'pending';
        case 'shipped':
            return 'pending';
        case 'out_for_delivery':
            return 'in_progress';
        case 'in_transit':
        case 'in_progress':
            return 'in_progress';
        case 'delivered':
            return 'completed';
        case 'cancelled':
            return 'cancelled';
        default:
            return 'pending';
    }
}

// Helper function to map delivery status to order status
function mapDeliveryStatusToOrderStatus(deliveryStatus) {
    switch (deliveryStatus) {
        case 'in_progress':
        case 'in_transit':
            return 'out_for_delivery';
        case 'delivered':
        case 'completed':
            return 'delivered'; // Mark as delivered immediately
        case 'proof_pending':
            return 'delivered'; // Keep as delivered when proof is pending
        case 'failed':
            return 'failed';
        default:
            return 'out_for_delivery';
    }
}

// Routes

// Driver Login endpoint
app.post('/api/auth/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        console.log('Login attempt:', { email: email, hasPassword: !!password });

        if (!email || !password) {
            console.log('Login failed: Missing email or password');
            return res.status(400).json({
                success: false,
                message: 'Email and password are required'
            });
        }

        // Query admin table for driver with matching email
        console.log('Querying database for driver with email:', email);
        const [users] = await pool.execute(
            'SELECT id, name, email, contact, address, position, password FROM admin WHERE email = ? AND position = ?',
            [email, 'driver']
        );

        console.log('Found users:', users.length);

        if (users.length === 0) {
            console.log('Login failed: No driver found with email:', email);
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password. Only drivers can login.'
            });
        }

        const user = users[0];
        console.log('User found:', { id: user.id, name: user.name, email: user.email, position: user.position });

        // Verify password using bcryptjs (compatible with PHP's password_verify)
        // This matches how AcclivityAdmin verifies passwords
        let passwordMatch = false;
        try {
            console.log('Verifying password with bcryptjs (compatible with PHP password_verify)...');
            passwordMatch = await bcrypt.compare(password, user.password);
            console.log('Password match:', passwordMatch);
        } catch (bcryptError) {
            console.error('Bcrypt error:', bcryptError);
            return res.status(500).json({
                success: false,
                message: 'Server error during password verification',
                error: bcryptError.message
            });
        }

        if (!passwordMatch) {
            console.log('Login failed: Password does not match');
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password'
            });
        }

        // Remove password from response
        delete user.password;

        console.log('Login successful for user:', user.email);
        res.json({
            success: true,
            message: 'Login successful',
            data: {
                id: user.id,
                name: user.name,
                email: user.email,
                contact: user.contact,
                address: user.address,
                position: user.position
            }
        });

    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({
            success: false,
            message: 'Login failed. Please try again.',
            error: error.message
        });
    }
});

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({ 
        success: true, 
        message: 'AcclivityDelivery API Server is running',
        timestamp: new Date().toISOString()
    });
});

// Debug endpoint to check database status
app.get('/api/debug/orders', async (req, res) => {
    try {
        // Check all orders
        const [allOrders] = await pool.execute('SELECT order_id, order_status, total_amount, order_date FROM orders ORDER BY order_date DESC LIMIT 10');
        
        // Check delivery orders
        const [deliveryOrders] = await pool.execute('SELECT order_id, delivery_status, assigned_driver FROM delivery_orders LIMIT 10');
        
        // Check order items
        const [orderItems] = await pool.execute('SELECT order_id, product_id, quantity FROM order_items LIMIT 10');
        
        // Check specific order items with products
        const [orderItemsWithProducts] = await pool.execute(`
            SELECT oi.order_id, oi.item_id, oi.product_id, oi.quantity, oi.price,
                   p.name as product_name, p.brand, p.volume_ml
            FROM order_items oi
            LEFT JOIN products p ON oi.product_id = p.id
            LIMIT 10
        `);
        
        res.json({
            success: true,
            data: {
                allOrders: allOrders,
                deliveryOrders: deliveryOrders,
                orderItems: orderItems,
                orderItemsWithProducts: orderItemsWithProducts,
                summary: {
                    totalOrders: allOrders.length,
                    totalDeliveryOrders: deliveryOrders.length,
                    totalOrderItems: orderItems.length,
                    totalOrderItemsWithProducts: orderItemsWithProducts.length
                }
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Debug query failed',
            error: error.message
        });
    }
});

// Get all deliveries - simple approach using order_items JOIN products
app.get('/api/deliveries', async (req, res) => {
    try {
        console.log('Fetching deliveries...');
        
        // Query to get all delivery_orders - start from delivery_orders to ensure we get all records
        const [rows] = await pool.execute(`
            SELECT 
                do.id as delivery_order_id,
                do.order_id,
                do.delivery_status,
                do.delivery_notes,
                do.assigned_driver,
                do.delivery_date,
                do.created_at as delivery_created_at,
                do.updated_at as delivery_updated_at,
                o.user_id,
                o.total_amount,
                o.order_status,
                o.payment_method,
                o.order_date,
                o.delivery_address_id,
                o.payment_status,
                u.name as customer_name,
                u.email as customer_email,
                u.contact as customer_contact,
                da.street,
                da.barangay,
                da.city,
                da.province,
                da.zip_code,
                oi.item_id AS id,
                oi.product_id,
                oi.quantity,
                oi.price,
                p.name as product_name,
                p.brand,
                p.volume_ml
            FROM delivery_orders do
            LEFT JOIN orders o ON do.order_id = o.order_id
            LEFT JOIN user_account u ON o.user_id = u.id
            LEFT JOIN delivery_addresses da ON o.delivery_address_id = da.id
            LEFT JOIN order_items oi ON o.order_id = oi.order_id
            LEFT JOIN products p ON oi.product_id = p.id
            ORDER BY do.created_at DESC, do.order_id, oi.item_id
        `);

        console.log('Query returned', rows.length, 'rows');
        if (rows.length > 0) {
            console.log('First row sample:', JSON.stringify(rows[0], null, 2));
        }

        // Group by delivery_order_id (or order_id if delivery_order_id is null)
        const deliveryMap = new Map();
        
        for (const row of rows) {
            // Use delivery_order_id as unique key, fallback to order_id
            const deliveryKey = row.delivery_order_id || row.order_id;
            const orderId = row.order_id;
            
            if (!deliveryMap.has(deliveryKey)) {
                // Use delivery_status from delivery_orders if available, otherwise use order_status
                const deliveryStatus = row.delivery_status || row.order_status;
                const delivery = {
                    id: orderId || deliveryKey,
                    orderId: orderId,
                    deliveryOrderId: row.delivery_order_id,
                    customerName: row.customer_name || 'Unknown Customer',
                    customerPhone: row.customer_contact || 'No contact',
                    customerEmail: row.customer_email || 'No email',
                    address: formatAddress(row),
                    scheduledTime: row.order_date || row.delivery_date || row.delivery_created_at,
                    status: mapDeliveryStatusApp(row.delivery_status, row.order_status),
                    orderStatus: row.order_status || 'pending',
                    deliveryStatus: row.delivery_status,
                    assignedDriver: row.assigned_driver || null,
                    deliveryDate: row.delivery_date || null,
                    deliveryNotes: row.delivery_notes || null,
                    deliveryCreatedAt: row.delivery_created_at || null,
                    deliveryUpdatedAt: row.delivery_updated_at || null,
                    totalAmount: parseFloat(row.total_amount || 0),
                    totalProducts: 0,
                    notes: row.delivery_notes || 'Ready for delivery',
                    distance: '0 km',
                    estimatedTime: '15 mins',
                    products: []
                };
                deliveryMap.set(deliveryKey, delivery);
            }
            
            // Add product if exists - using exact admin panel OrderController field names
            if (row.id && row.product_id) {
                const quantity = parseInt(row.quantity || 0);
                const price = parseFloat(row.price || 0);
                const subtotal = quantity * price;
                
                const product = {
                    id: row.id,
                    product_id: row.product_id,
                    quantity: quantity,
                    price: price,
                    product_name: row.product_name || 'Unknown Product',
                    brand: row.brand || 'Unknown Brand',
                    volume_ml: row.volume_ml || 0,
                    subtotal: subtotal,
                    // Keep legacy fields for compatibility
                    name: row.product_name || 'Unknown Product',
                    product_brand: row.brand || 'Unknown Brand',
                    product_volume: row.volume_ml || 0,
                    unit_price: price,
                    total_price: subtotal,
                    unitPrice: price,
                    totalPrice: subtotal
                };
                deliveryMap.get(deliveryKey).products.push(product);
                console.log('Added product:', product.product_name, 'for order:', orderId);
            }
        }
        
        // Calculate totals
        const deliveries = Array.from(deliveryMap.values()).map(delivery => {
            delivery.totalProducts = delivery.products.reduce((sum, product) => sum + product.quantity, 0);
            delivery.notes = `Ready for delivery - ${delivery.products.length} items`;
            return delivery;
        });

        console.log('Found', deliveries.length, 'deliveries');

        res.json({
            success: true,
            data: deliveries,
            count: deliveries.length
        });

    } catch (error) {
        console.error('Error fetching deliveries:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch deliveries',
            error: error.message
        });
    }
});

// Get single delivery by ID
app.get('/api/deliveries/:id', async (req, res) => {
    try {
        const orderId = req.params.id;

        const [rows] = await pool.execute(`
            SELECT 
                o.order_id,
                o.user_id,
                o.total_amount,
                o.order_status,
                o.payment_method,
                o.order_date,
                o.delivery_address_id,
                o.payment_status,
                u.name as customer_name,
                u.email as customer_email,
                u.contact as customer_contact,
                da.street,
                da.barangay,
                da.city,
                da.province,
                da.zip_code,
                oi.item_id AS id,
                oi.product_id,
                oi.quantity,
                oi.price,
                p.name as product_name,
                p.brand,
                p.volume_ml,
                do.id as delivery_order_id,
                do.delivery_status,
                do.delivery_notes,
                do.assigned_driver,
                do.delivery_date,
                do.created_at as delivery_created_at,
                do.updated_at as delivery_updated_at
            FROM orders o
            LEFT JOIN user_account u ON o.user_id = u.id
            LEFT JOIN delivery_addresses da ON o.delivery_address_id = da.id
            LEFT JOIN order_items oi ON o.order_id = oi.order_id
            LEFT JOIN products p ON oi.product_id = p.id
            LEFT JOIN delivery_orders do ON o.order_id = do.order_id
            WHERE o.order_id = ?
            ORDER BY oi.item_id
        `, [orderId]);

        if (rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Delivery not found'
            });
        }

        const order = rows[0];
        const products = rows.filter(row => row.id).map(row => {
            const quantity = parseInt(row.quantity || 0);
            const price = parseFloat(row.price || 0);
            const subtotal = quantity * price;
            
            return {
                id: row.id,
                product_id: row.product_id,
                quantity: quantity,
                price: price,
                product_name: row.product_name || 'Unknown Product',
                brand: row.brand || 'Unknown Brand',
                volume_ml: row.volume_ml || 0,
                subtotal: subtotal,
                // Keep legacy fields for compatibility
                name: row.product_name || 'Unknown Product',
                product_brand: row.brand || 'Unknown Brand',
                product_volume: row.volume_ml || 0,
                unit_price: price,
                total_price: subtotal,
                unitPrice: price,
                totalPrice: subtotal
            };
        });

        const delivery = {
            id: order.order_id,
            orderId: order.order_id,
            customerName: order.customer_name || 'Unknown Customer',
            customerPhone: order.customer_contact || 'No contact',
            customerEmail: order.customer_email || 'No email',
            address: formatAddress(order),
            scheduledTime: order.order_date,
            status: mapDeliveryStatusApp(order.delivery_status, order.order_status),
            orderStatus: order.order_status,
            deliveryStatus: order.delivery_status,
            assignedDriver: order.assigned_driver || null,
            deliveryDate: order.delivery_date || null,
            deliveryNotes: order.delivery_notes || null,
            deliveryCreatedAt: order.delivery_created_at || null,
            deliveryUpdatedAt: order.delivery_updated_at || null,
            totalAmount: parseFloat(order.total_amount || 0),
            totalProducts: products.reduce((sum, product) => sum + product.quantity, 0),
            notes: order.delivery_notes || `Ready for delivery - ${products.length} items`,
            distance: '0 km',
            estimatedTime: '15 mins',
            products: products
        };

        res.json({
            success: true,
            data: delivery
        });

    } catch (error) {
        console.error('Error fetching delivery:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch delivery',
            error: error.message
        });
    }
});

// Update delivery status
app.put('/api/deliveries/:id/status', async (req, res) => {
    try {
        const orderId = req.params.id;
        const { status, driverId } = req.body;

        if (!status) {
            return res.status(400).json({
                success: false,
                message: 'Status is required'
            });
        }

        // Update order status
        const orderStatus = mapDeliveryStatusToOrderStatus(status);
        await pool.execute(
            'UPDATE orders SET order_status = ? WHERE order_id = ?',
            [orderStatus, orderId]
        );

        // Create or update delivery record
        await pool.execute(`
            INSERT INTO delivery_orders (order_id, delivery_status, assigned_driver, delivery_date, created_at) 
            VALUES (?, ?, ?, NOW(), NOW()) 
            ON DUPLICATE KEY UPDATE 
            delivery_status = VALUES(delivery_status),
            assigned_driver = VALUES(assigned_driver),
            delivery_date = CASE WHEN VALUES(delivery_status) = 'delivered' OR VALUES(delivery_status) = 'completed' THEN NOW() ELSE delivery_date END,
            updated_at = NOW()
        `, [orderId, status, driverId || null]);

        res.json({
            success: true,
            message: 'Delivery status updated successfully'
        });

    } catch (error) {
        console.error('Error updating delivery status:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update delivery status',
            error: error.message
        });
    }
});

// Submit delivery proof
app.post('/api/deliveries/:id/proof', async (req, res) => {
    try {
        const orderId = req.params.id;
        const { imageData, driverId } = req.body; // imageData should be base64 encoded

        if (!imageData) {
            return res.status(400).json({
                success: false,
                message: 'Image proof is required'
            });
        }

        // Convert base64 to buffer for BLOB storage
        const imageBuffer = Buffer.from(imageData, 'base64');

        // Update delivery_orders with proof
        await pool.execute(`
            UPDATE delivery_orders 
            SET delivery_proof_image = ?, 
                proof_submitted = TRUE, 
                proof_submitted_at = NOW(),
                delivery_status = 'completed',
                updated_at = NOW()
            WHERE order_id = ?
        `, [imageBuffer, orderId]);

        // Keep orders table as delivered (already set when marked as delivered)
        // No need to update orders table again

        res.json({
            success: true,
            message: 'Delivery proof submitted successfully'
        });

    } catch (error) {
        console.error('Error submitting delivery proof:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to submit delivery proof',
            error: error.message
        });
    }
});

// Get driver dashboard statistics
app.get('/api/driver/stats', async (req, res) => {
    try {
        const driverId = req.query.driverId;
        
        if (!driverId) {
            return res.status(400).json({
                success: false,
                message: 'Driver ID is required'
            });
        }

        // Total deliveries assigned to this driver (all time)
        const [todayDeliveries] = await pool.execute(`
            SELECT COUNT(*) as count
            FROM delivery_orders do
            LEFT JOIN orders o ON do.order_id = o.order_id
            WHERE do.assigned_driver = ? 
        `, [driverId]);

        // Amount to deposit (sum of all completed deliveries that haven't been deposited)
        const [amountToDeposit] = await pool.execute(`
            SELECT COALESCE(SUM(o.total_amount), 0) as total
            FROM delivery_orders do
            LEFT JOIN orders o ON do.order_id = o.order_id
            WHERE do.assigned_driver = ?
            AND do.delivery_status IN ('delivered', 'completed')
            AND o.payment_status = 'paid'
        `, [driverId]);

        // Total completed deliveries for this driver (all time)
        const [completedToday] = await pool.execute(`
            SELECT COUNT(*) as count
            FROM delivery_orders do
            WHERE do.assigned_driver = ?
            AND do.delivery_status IN ('delivered', 'completed')
        `, [driverId]);

        // Pending deliveries
        const [pendingDeliveries] = await pool.execute(`
            SELECT COUNT(*) as count
            FROM delivery_orders do
            WHERE do.assigned_driver = ?
            AND do.delivery_status IN ('pending', 'in_progress')
        `, [driverId]);

        res.json({
            success: true,
            data: {
                todayDeliveries: todayDeliveries[0].count || 0,
                amountToDeposit: parseFloat(amountToDeposit[0].total || 0),
                completedDeliveries: completedToday[0].count || 0,
                pendingDeliveries: pendingDeliveries[0].count || 0
            }
        });

    } catch (error) {
        console.error('Error fetching driver stats:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch driver statistics',
            error: error.message
        });
    }
});

// Get driver profile statistics
app.get('/api/driver/profile-stats', async (req, res) => {
    try {
        const driverId = req.query.driverId;
        
        if (!driverId) {
            return res.status(400).json({
                success: false,
                message: 'Driver ID is required'
            });
        }

        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const todayStart = today.toISOString().slice(0, 19).replace('T', ' ');

        // Total deliveries
        const [totalDeliveries] = await pool.execute(`
            SELECT COUNT(*) as count
            FROM delivery_orders
            WHERE assigned_driver = ?
        `, [driverId]);

        // Total collections (sum of all completed deliveries)
        const [totalCollections] = await pool.execute(`
            SELECT COALESCE(SUM(o.total_amount), 0) as total
            FROM delivery_orders do
            LEFT JOIN orders o ON do.order_id = o.order_id
            WHERE do.assigned_driver = ?
            AND do.delivery_status IN ('delivered', 'completed')
            AND o.payment_status = 'paid'
        `, [driverId]);

        // Completed today
        const [completedToday] = await pool.execute(`
            SELECT COUNT(*) as count
            FROM delivery_orders
            WHERE assigned_driver = ?
            AND delivery_status IN ('delivered', 'completed')
            AND DATE(updated_at) = DATE(?)
        `, [driverId, todayStart]);

        // Rating: average delivery_rating from order_feedback for this driver's delivered/completed orders
        const [ratingRows] = await pool.execute(`
            SELECT COALESCE(AVG(ofb.delivery_rating), 0) AS rating
            FROM order_feedback ofb
            JOIN orders o ON ofb.order_id = o.order_id
            JOIN delivery_orders do ON do.order_id = o.order_id
            WHERE do.assigned_driver = ?
              AND do.delivery_status IN ('delivered', 'completed')
        `, [driverId]);

        const rating = parseFloat(ratingRows[0]?.rating || 0);

        res.json({
            success: true,
            data: {
                totalDeliveries: totalDeliveries[0].count || 0,
                totalCollections: parseFloat(totalCollections[0].total || 0),
                rating: rating,
                completedToday: completedToday[0].count || 0
            }
        });

    } catch (error) {
        console.error('Error fetching driver profile stats:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch driver profile statistics',
            error: error.message
        });
    }
});

// Get driver collections/earnings
app.get('/api/driver/collections', async (req, res) => {
    try {
        const driverId = req.query.driverId;
        
        if (!driverId) {
            return res.status(400).json({
                success: false,
                message: 'Driver ID is required'
            });
        }

        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const todayStart = today.toISOString().slice(0, 19).replace('T', ' ');

        // Get start of week (Monday)
        const weekStart = new Date(today);
        weekStart.setDate(today.getDate() - today.getDay() + 1);
        weekStart.setHours(0, 0, 0, 0);
        const weekStartStr = weekStart.toISOString().slice(0, 19).replace('T', ' ');

        // Get start of month
        const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
        monthStart.setHours(0, 0, 0, 0);
        const monthStartStr = monthStart.toISOString().slice(0, 19).replace('T', ' ');

        // Today's collections
        const [todayCollections] = await pool.execute(`
            SELECT COALESCE(SUM(o.total_amount), 0) as total
            FROM delivery_orders do
            LEFT JOIN orders o ON do.order_id = o.order_id
            WHERE do.assigned_driver = ?
            AND do.delivery_status IN ('delivered', 'completed')
            AND DATE(do.updated_at) = DATE(?)
            AND o.payment_status = 'paid'
        `, [driverId, todayStart]);

        // This week's collections
        const [weekCollections] = await pool.execute(`
            SELECT COALESCE(SUM(o.total_amount), 0) as total
            FROM delivery_orders do
            LEFT JOIN orders o ON do.order_id = o.order_id
            WHERE do.assigned_driver = ?
            AND do.delivery_status IN ('delivered', 'completed')
            AND do.updated_at >= ?
            AND o.payment_status = 'paid'
        `, [driverId, weekStartStr]);

        // This month's collections
        const [monthCollections] = await pool.execute(`
            SELECT COALESCE(SUM(o.total_amount), 0) as total
            FROM delivery_orders do
            LEFT JOIN orders o ON do.order_id = o.order_id
            WHERE do.assigned_driver = ?
            AND do.delivery_status IN ('delivered', 'completed')
            AND do.updated_at >= ?
            AND o.payment_status = 'paid'
        `, [driverId, monthStartStr]);

        // Total collections
        const [totalCollections] = await pool.execute(`
            SELECT COALESCE(SUM(o.total_amount), 0) as total
            FROM delivery_orders do
            LEFT JOIN orders o ON do.order_id = o.order_id
            WHERE do.assigned_driver = ?
            AND do.delivery_status IN ('delivered', 'completed')
            AND o.payment_status = 'paid'
        `, [driverId]);

        // Get transactions (completed deliveries with details)
        const [transactions] = await pool.execute(`
            SELECT 
                do.order_id as id,
                'collection' as type,
                o.total_amount as amount,
                CONCAT('Order #', do.order_id, ' collected from ', u.name, ' - ', 
                    COALESCE(da.city, da.barangay, 'Unknown')) as description,
                do.updated_at as date,
                'awaiting_deposit' as status
            FROM delivery_orders do
            LEFT JOIN orders o ON do.order_id = o.order_id
            LEFT JOIN user_account u ON o.user_id = u.id
            LEFT JOIN delivery_addresses da ON o.delivery_address_id = da.id
            WHERE do.assigned_driver = ?
            AND do.delivery_status IN ('delivered', 'completed')
            AND o.payment_status = 'paid'
            ORDER BY do.updated_at DESC
            LIMIT 50
        `, [driverId]);

        res.json({
            success: true,
            data: {
                collections: {
                    today: parseFloat(todayCollections[0].total || 0),
                    thisWeek: parseFloat(weekCollections[0].total || 0),
                    thisMonth: parseFloat(monthCollections[0].total || 0),
                    total: parseFloat(totalCollections[0].total || 0)
                },
                transactions: transactions.map(t => ({
                    id: t.id,
                    type: t.type,
                    amount: parseFloat(t.amount || 0),
                    description: t.description,
                    date: t.date,
                    status: t.status
                }))
            }
        });

    } catch (error) {
        console.error('Error fetching driver collections:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch driver collections',
            error: error.message
        });
    }
});

// Get delivery statistics (legacy endpoint)
app.get('/api/deliveries/stats', async (req, res) => {
    try {
        const [stats] = await pool.execute(`
            SELECT 
                COUNT(*) as total_deliveries,
                SUM(CASE WHEN order_status = 'shipped' THEN 1 ELSE 0 END) as pending_deliveries,
                SUM(CASE WHEN order_status = 'out_for_delivery' THEN 1 ELSE 0 END) as in_progress_deliveries,
                SUM(CASE WHEN order_status = 'delivered' THEN 1 ELSE 0 END) as completed_deliveries
            FROM orders 
            WHERE order_status IN ('shipped', 'out_for_delivery', 'delivered')
        `);

        res.json({
            success: true,
            data: stats[0]
        });

    } catch (error) {
        console.error('Error fetching delivery stats:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch delivery statistics',
            error: error.message
        });
    }
});

// Error handling middleware
app.use((err, req, res, next) => {
    console.error('Unhandled error:', err);
    res.status(500).json({
        success: false,
        message: 'Internal server error',
        error: process.env.NODE_ENV === 'development' ? err.message : 'Something went wrong'
    });
});

// 404 handler
app.use('*', (req, res) => {
    res.status(404).json({
        success: false,
        message: 'Endpoint not found'
    });
});

// Start server
app.listen(PORT, () => {
    console.log(`🚀 AcclivityDelivery API Server running on port ${PORT}`);
    console.log(`📊 Health check: http://localhost:${PORT}/health`);
    console.log(`📦 Deliveries API: http://localhost:${PORT}/api/deliveries`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
    console.log('SIGTERM received, shutting down gracefully');
    pool.end(() => {
        console.log('Database pool closed');
        process.exit(0);
    });
});

process.on('SIGINT', () => {
    console.log('SIGINT received, shutting down gracefully');
    pool.end(() => {
        console.log('Database pool closed');
        process.exit(0);
    });
});
