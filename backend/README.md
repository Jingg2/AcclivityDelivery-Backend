# AcclivityDelivery Backend API

This is the Node.js backend server for the AcclivityDelivery mobile application.

## Prerequisites

- Node.js (version 14 or higher)
- MySQL database with the `acclivity` database
- XAMPP or similar local server running MySQL

## Installation

1. Navigate to the backend directory:
   ```bash
   cd AcclivityDelivery/backend
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

## Configuration

The server is configured to connect to a MySQL database with the following settings:
- Host: localhost
- User: root
- Password: (empty)
- Database: acclivity

You can modify these settings in `server.js` if needed.

## Running the Server

### Development Mode (with auto-restart)
```bash
npm run dev
```

### Production Mode
```bash
npm start
```

The server will start on port 3001 by default.

## API Endpoints

### Health Check
- **GET** `/health`
  - Returns server status and timestamp

### Deliveries
- **GET** `/api/deliveries`
  - Returns all orders ready for delivery
  - Includes customer info, address, and product details

- **GET** `/api/deliveries/:id`
  - Returns specific delivery by order ID

- **PUT** `/api/deliveries/:id/status`
  - Updates delivery status
  - Body: `{ "status": "in_progress|delivered|failed", "driverId": "driver_001" }`

- **GET** `/api/deliveries/stats`
  - Returns delivery statistics

## Database Schema

The API expects the following tables:
- `orders` - Main orders table
- `user_account` - Customer information
- `delivery_addresses` - Delivery addresses
- `order_items` - Order line items
- `products` - Product catalog
- `delivery_orders` - Delivery tracking

## Testing

You can test the API using:
- Postman
- curl commands
- The React Native app

Example curl command:
```bash
curl http://localhost:3001/api/deliveries
```

## Error Handling

The API returns consistent error responses:
```json
{
  "success": false,
  "message": "Error description",
  "error": "Detailed error message"
}
```

## CORS

CORS is enabled to allow requests from the React Native app running on different ports.

## Logs

The server logs all database operations and errors to the console for debugging.
