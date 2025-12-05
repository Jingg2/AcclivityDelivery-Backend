// Simple test script to verify login endpoint
const mysql = require('mysql2/promise');
const crypto = require('crypto');

const dbConfig = {
    host: 'localhost',
    user: 'root',
    password: '',
    database: 'acclivity',
};

async function testLogin() {
    try {
        const connection = await mysql.createConnection(dbConfig);
        console.log('✓ Database connected');
        
        // Test query for drivers
        const [drivers] = await connection.execute(
            'SELECT id, name, email, position FROM admin WHERE position = ?',
            ['driver']
        );
        
        console.log('\nDrivers in database:');
        drivers.forEach(driver => {
            console.log(`- ID: ${driver.id}, Name: ${driver.name}, Email: ${driver.email}`);
        });
        
        if (drivers.length === 0) {
            console.log('\n⚠ No drivers found in database!');
            console.log('Please create a driver account in OwnerAdmin with position = "driver"');
        } else {
            console.log(`\n✓ Found ${drivers.length} driver(s)`);
            
            // Check password format
            const [driverDetails] = await connection.execute(
                'SELECT id, email, password, salt FROM admin WHERE position = ? LIMIT 1',
                ['driver']
            );
            
            if (driverDetails.length > 0) {
                const driver = driverDetails[0];
                console.log('\nPassword storage info:');
                console.log(`- Password length: ${driver.password ? driver.password.length : 0}`);
                console.log(`- Has salt column: ${driver.salt !== undefined ? 'Yes' : 'No'}`);
                console.log(`- Salt value: ${driver.salt || '(empty or null)'}`);
                console.log(`- Password format: ${driver.password ? driver.password.substring(0, 20) + '...' : 'null'}`);
            }
        }
        
        await connection.end();
    } catch (error) {
        console.error('✗ Error:', error.message);
        console.error('Full error:', error);
    }
}

testLogin();

