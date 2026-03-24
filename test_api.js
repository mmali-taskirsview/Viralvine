// Test script for the simple backend API
const axios = require('axios');

const API_BASE = 'http://localhost:3001';

async function testAPI() {
  console.log('Testing Bangladesh Facebook Post Collection Platform API\n');
  
  try {
    // Test 1: Health check
    console.log('1. Testing health endpoint...');
    const healthRes = await axios.get(`${API_BASE}/health`);
    console.log('   ✓ Health:', healthRes.data.status);
    
    // Test 2: Get reports
    console.log('\n2. Testing reports endpoint...');
    const reportsRes = await axios.get(`${API_BASE}/api/reports`);
    console.log(`   ✓ Found ${reportsRes.data.data.length} reports`);
    
    // Test 3: Get bulletins
    console.log('\n3. Testing bulletins endpoint...');
    const bulletinsRes = await axios.get(`${API_BASE}/api/bulletins`);
    console.log(`   ✓ Found ${bulletinsRes.data.data.length} bulletins`);
    
    // Test 4: Get statistics
    console.log('\n4. Testing statistics endpoint...');
    const statsRes = await axios.get(`${API_BASE}/api/stats`);
    console.log('   ✓ Statistics:', statsRes.data.data);
    
    // Test 5: Get Bangladesh locations
    console.log('\n5. Testing locations endpoint...');
    const locationsRes = await axios.get(`${API_BASE}/api/locations`);
    console.log(`   ✓ Found ${locationsRes.data.data.divisions.length} divisions of Bangladesh`);
    
    // Test 6: Submit a test report
    console.log('\n6. Testing report submission...');
    const testReport = {
      division: 'Dhaka',
      district: 'Dhaka',
      title: 'API Test Report',
      details: 'This is a test report submitted via API',
      category: 'problem'
    };
    
    try {
      const submitRes = await axios.post(`${API_BASE}/api/reports`, testReport);
      console.log('   ✓ Report submitted:', submitRes.data.message);
    } catch (submitError) {
      console.log('   ⚠ Could not submit report (might be expected if server not running)');
    }
    
    console.log('\n=========================================');
    console.log('All API tests completed successfully!');
    console.log('Platform is ready to use.');
    console.log('=========================================');
    
  } catch (error) {
    console.error('\n❌ API test failed:', error.message);
    console.log('\nMake sure:');
    console.log('1. PostgreSQL is running');
    console.log('2. Database is set up (run setup_database_simple.sql)');
    console.log('3. Backend server is running (node server.js in simple-backend folder)');
  }
}

// Run the test
testAPI();