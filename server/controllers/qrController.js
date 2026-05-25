const Table = require('../models/Table');
const Restaurant = require('../models/Restaurant');
const QrLog = require('../models/QrLog');
const QRCode = require('qrcode');
const crypto = require('crypto');
const mongoose = require('mongoose');
const os = require('os');

function getLocalIp() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

// Generate or fetch QR code for a table (Admin)
exports.generateTableQr = async (req, res) => {
  try {
    const tableId = req.params.tableId;
    const restaurantId = req.restaurantId;

    const table = await Table.findOne({ _id: tableId, restaurantId });
    if (!table) {
      return res.status(404).json({ message: 'Table not found.' });
    }

    let host = process.env.PUBLIC_SERVER_URL || `${req.protocol}://${req.get('host')}`;
    if (host.includes('localhost') || host.includes('127.0.0.1')) {
      const localIp = getLocalIp();
      host = host.replace(/localhost|127\.0\.0\.1/, localIp);
    }

    // Generate shortCode if it doesn't exist
    if (!table.shortCode) {
      // 6 characters random string
      table.shortCode = crypto.randomBytes(3).toString('hex').toUpperCase();
    }

    const redirectUrl = `${host}/t/${table.shortCode}`;
    
    // Always regenerate to ensure it points to the correct host
    const qrDataUrl = await QRCode.toDataURL(redirectUrl, {
      width: 400,
      margin: 2,
      color: {
        dark: '#000000',
        light: '#ffffff'
      }
    });

    table.qrCode = qrDataUrl;
    table.qrPath = redirectUrl; // storing the url as path for easy reference
    await table.save();

    res.json({ table, qrCode: qrDataUrl, shortCode: table.shortCode, redirectUrl });
  } catch (error) {
    console.error('generateTableQr error:', error);
    res.status(500).json({ message: 'Failed to generate QR code.', error: error.message });
  }
};

// Handle QR scan and redirect (Public)
exports.handleQrRedirect = async (req, res) => {
  try {
    const { code } = req.params;
    
    const table = await Table.findOne({ shortCode: code }).populate('restaurantId');
    if (!table || !table.restaurantId) {
      return res.status(404).send('<h1 style="font-family:sans-serif">Invalid or expired QR code</h1>');
    }

    const restaurant = table.restaurantId;

    // Log the scan
    await QrLog.create({
      tableId: table._id,
      restaurantId: restaurant._id,
      shortCode: code,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent') || 'Unknown',
    });

    // Redirect to the customer menu URL
    // e.g. /template-preview/restro-slug?table=42
    const clientOrigin = process.env.CLIENT_URL || `http://localhost:3000`;
    // We redirect to the template preview for now.
    // In phase 2, we will make a dedicated Next.js public menu page
    const redirectUrl = `/template-preview/${restaurant.slug}?table=${table.number}`;

    res.redirect(redirectUrl);
  } catch (error) {
    console.error('handleQrRedirect error:', error);
    res.status(500).send('<h1 style="font-family:sans-serif">Error processing QR code</h1>');
  }
};

// Get analytics for QR scans (Admin)
exports.getQrAnalytics = async (req, res) => {
  try {
    const restaurantId = req.restaurantId;
    
    // Group by date
    const pipeline = [
      { $match: { restaurantId: new mongoose.Types.ObjectId(restaurantId) } },
      {
        $group: {
          _id: {
            $dateToString: { format: "%Y-%m-%d", date: "$createdAt" }
          },
          count: { $sum: 1 }
        }
      },
      { $sort: { _id: 1 } } // Sort by date ascending
    ];

    const timeline = await QrLog.aggregate(pipeline);
    
    // Group by table
    const tablePipeline = [
      { $match: { restaurantId: new mongoose.Types.ObjectId(restaurantId) } },
      {
        $group: {
          _id: "$tableId",
          count: { $sum: 1 }
        }
      },
      {
        $lookup: {
          from: 'tables',
          localField: '_id',
          foreignField: '_id',
          as: 'table'
        }
      },
      { $unwind: "$table" },
      {
        $project: {
          tableNumber: "$table.number",
          tableName: "$table.name",
          count: 1
        }
      },
      { $sort: { count: -1 } }
    ];

    const tableStats = await QrLog.aggregate(tablePipeline);

    res.json({ timeline, tableStats });
  } catch (error) {
    console.error('getQrAnalytics error:', error);
    res.status(500).json({ message: 'Failed to fetch analytics.', error: error.message });
  }
};
