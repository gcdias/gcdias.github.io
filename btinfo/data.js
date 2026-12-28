'use strict';

// Bluetooth SIG assigned numbers (the subset worth naming), keyed by 16-bit id.
const SERVICES = {
  0x1800: 'Generic Access', 0x1801: 'Generic Attribute', 0x1802: 'Immediate Alert', 0x1803: 'Link Loss',
  0x1804: 'Tx Power', 0x1805: 'Current Time', 0x1806: 'Reference Time Update', 0x1807: 'Next DST Change',
  0x1808: 'Glucose', 0x1809: 'Health Thermometer', 0x180a: 'Device Information', 0x180d: 'Heart Rate',
  0x180e: 'Phone Alert Status', 0x180f: 'Battery', 0x1810: 'Blood Pressure', 0x1811: 'Alert Notification',
  0x1812: 'Human Interface Device', 0x1813: 'Scan Parameters', 0x1814: 'Running Speed and Cadence',
  0x1815: 'Automation IO', 0x1816: 'Cycling Speed and Cadence', 0x1818: 'Cycling Power',
  0x1819: 'Location and Navigation', 0x181a: 'Environmental Sensing', 0x181b: 'Body Composition',
  0x181c: 'User Data', 0x181d: 'Weight Scale', 0x181e: 'Bond Management', 0x181f: 'Continuous Glucose Monitoring',
  0x1820: 'Internet Protocol Support', 0x1821: 'Indoor Positioning', 0x1822: 'Pulse Oximeter',
  0x1823: 'HTTP Proxy', 0x1824: 'Transport Discovery', 0x1825: 'Object Transfer', 0x1826: 'Fitness Machine',
  0x1827: 'Mesh Provisioning', 0x1828: 'Mesh Proxy', 0x1829: 'Reconnection Configuration',
  0x183a: 'Insulin Delivery', 0x183b: 'Binary Sensor', 0x183c: 'Emergency Configuration',
  0x1843: 'Audio Input Control', 0x1844: 'Volume Control', 0x1845: 'Volume Offset Control',
  0x1846: 'Coordinated Set Identification', 0x1847: 'Device Time', 0x1848: 'Media Control',
  0x1849: 'Generic Media Control', 0x184b: 'Telephone Bearer', 0x184c: 'Generic Telephone Bearer',
  0x184d: 'Microphone Control', 0x184e: 'LE Audio Stream Control', 0x184f: 'LE Audio Broadcast Scan',
  0x1850: 'LE Audio Published Capabilities', 0x1851: 'LE Audio Basic Announcement',
  0x1852: 'LE Audio Broadcast Announcement', 0x1853: 'LE Audio Common Audio', 0x1854: 'Hearing Access',
  0x1855: 'Telephony and Media Audio', 0x1856: 'LE Audio Public Broadcast',
  // Company-assigned and widely used unofficial ids
  0xfcd2: 'BTHome', 0xfd5a: 'Samsung SmartTag', 0xfd6f: 'Exposure Notification', 0xfe2c: 'Google Fast Pair',
  0xfe59: 'Nordic Secure DFU', 0xfe95: 'Xiaomi MiBeacon', 0xfe9f: 'Google', 0xfeaa: 'Eddystone',
  0xfeed: 'Tile', 0xfff6: 'Matter', 0xffe0: 'Serial (HM-10)', 0xfff0: 'Vendor serial (FFF0)',
};

const LONG_SERVICES = {
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e': 'Nordic UART',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455': 'Microchip Transparent UART',
  '00001530-1212-efde-1523-785feabcd123': 'Nordic Legacy DFU',
  '8d53dc1d-1db7-4cd3-868b-8a527460aa84': 'MCUmgr SMP',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2': 'BLE serial (ISSC)',
};

const CHARACTERISTICS = {
  0x2a00: 'Device Name', 0x2a01: 'Appearance', 0x2a04: 'Preferred Connection Parameters',
  0x2a05: 'Service Changed', 0x2a06: 'Alert Level', 0x2a07: 'Tx Power Level', 0x2a08: 'Date Time',
  0x2a19: 'Battery Level', 0x2a1c: 'Temperature Measurement', 0x2a23: 'System ID', 0x2a24: 'Model Number',
  0x2a26: 'Firmware Revision', 0x2a27: 'Hardware Revision', 0x2a28: 'Software Revision',
  0x2a29: 'Manufacturer Name', 0x2a2a: 'Regulatory Certification', 0x2a2b: 'Current Time',
  0x2a35: 'Blood Pressure Measurement', 0x2a37: 'Heart Rate Measurement', 0x2a38: 'Body Sensor Location',
  0x2a39: 'Heart Rate Control Point', 0x2a50: 'PnP ID', 0x2a53: 'RSC Measurement', 0x2a5b: 'CSC Measurement',
  0x2a63: 'Cycling Power Measurement', 0x2a6d: 'Pressure', 0x2a6e: 'Temperature', 0x2a6f: 'Humidity',
  0x2a9d: 'Weight Measurement', 0x2aa6: 'Central Address Resolution', 0x2acc: 'Fitness Machine Feature',
  0x2ad9: 'Fitness Machine Control Point', 0x2b29: 'Client Supported Features', 0x2b2a: 'Database Hash',
  0x2b3a: 'Server Supported Features', 0xffe1: 'Serial data',
};

const COMPANIES = {
  0x0001: 'Nokia', 0x0002: 'Intel', 0x0006: 'Microsoft', 0x000a: 'Qualcomm (CSR)', 0x000d: 'Texas Instruments',
  0x000f: 'Broadcom', 0x001d: 'Qualcomm', 0x0030: 'STMicroelectronics', 0x0046: 'MediaTek', 0x004c: 'Apple',
  0x0055: 'Plantronics', 0x0057: 'Harman', 0x0059: 'Nordic Semiconductor', 0x0067: 'GN Audio (Jabra)',
  0x006b: 'Polar', 0x0075: 'Samsung', 0x0087: 'Garmin', 0x009e: 'Bose', 0x00c4: 'LG Electronics',
  0x00e0: 'Google', 0x0103: 'Bang & Olufsen', 0x012d: 'Sony', 0x0131: 'Cypress', 0x0157: 'Huami (Amazfit)',
  0x0171: 'Amazon', 0x01ab: 'Meta', 0x01da: 'Logitech', 0x022b: 'Tesla', 0x027d: 'Huawei', 0x02e5: 'Espressif',
  0x038f: 'Xiaomi', 0x0499: 'Ruuvi', 0x05a7: 'Sonos', 0x0822: 'Adafruit', 0x0969: 'SwitchBot',
};

// First byte of Apple's manufacturer data
const APPLE_TYPES = {
  0x05: 'AirDrop', 0x06: 'HomeKit', 0x07: 'AirPods pairing', 0x09: 'AirPlay',
  0x0c: 'Handoff', 0x0f: 'Apple Nearby', 0x10: 'Apple Nearby', 0x12: 'Find My',
};

// Appearance category (value >> 6)
const APPEARANCES = {
  1: 'Phone', 2: 'Computer', 3: 'Watch', 4: 'Clock', 5: 'Display', 6: 'Remote control', 7: 'Eyeglasses',
  8: 'Tag', 9: 'Keyring', 10: 'Media player', 11: 'Barcode scanner', 12: 'Thermometer', 13: 'Heart rate sensor',
  14: 'Blood pressure monitor', 15: 'Input device', 16: 'Glucose meter', 17: 'Running sensor',
  18: 'Cycling sensor', 19: 'Control device', 20: 'Network device', 21: 'Sensor', 22: 'Light fixture',
  23: 'Fan', 24: 'HVAC', 33: 'Audio sink', 34: 'Audio source', 37: 'Wearable audio', 41: 'Hearing aid',
  42: 'Gaming', 49: 'Pulse oximeter', 50: 'Weight scale',
};
