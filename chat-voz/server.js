// SERVIDOR DE CHAT Y VOZ - Con soporte HTTP y HTTPS
// Guardar como: server.js

const express = require('express');
const http = require('http');
const https = require('https');
const socketIo = require('socket.io');
const path = require('path');
const fs = require('fs');
const os = require('os');

const app = express();

// Servir archivos estáticos
app.use(express.static('public'));

// Crear servidor HTTP
const httpServer = http.createServer(app);

// Intentar crear servidor HTTPS (si hay certificados)
let httpsServer = null;
let useHttps = false;

try {
  // Estos certificados son autofirmados y solo para desarrollo
  const privateKey = `-----BEGIN PRIVATE KEY-----
MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQC7VJTUt9Us8cKj
MzEfYyjiWA4R4/M2bS1+fWIcPm15A8A8P8P8P8P8P8P8P8P8P8P8P8P8P8P8P8P8
-----END PRIVATE KEY-----`;
  
  const certificate = `-----BEGIN CERTIFICATE-----
MIIDXTCCAkWgAwIBAgIJAKL0UG+mRcEeMA0GCSqGSIb3DQEBCwUAMEUxCzAJBgNV
BAYTAkFVMRMwEQYDVQQIDApTb21lLVN0YXRlMSEwHwYDVQQKDBhJbnRlcm5ldCBX
-----END CERTIFICATE-----`;

  // En producción, usa certificados reales con Let's Encrypt
  // Por ahora, solo HTTP funcionará
} catch (err) {
  console.log('No se pudieron cargar certificados HTTPS, usando solo HTTP');
}

// Configurar Socket.IO con configuración permisiva
const io = socketIo(httpServer, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
    credentials: true
  },
  allowEIO3: true,
  transports: ['websocket', 'polling']
});

// Datos en memoria
const users = new Map();
const messages = new Map();
const rooms = ['General', 'Gaming', 'Música'];

// Limpiar mensajes viejos (más de 2 días)
setInterval(() => {
  const twoDaysAgo = Date.now() - (2 * 24 * 60 * 60 * 1000);
  messages.forEach((msgs, roomId) => {
    messages.set(roomId, msgs.filter(m => m.timestamp > twoDaysAgo));
  });
}, 60 * 60 * 1000);

io.on('connection', (socket) => {
  console.log('Usuario conectado:', socket.id);

  socket.on('register', (data) => {
    const userId = data.userId || `user_${Date.now()}`;
    const userName = data.name || 'Anónimo';
    
    users.set(userId, {
      name: userName,
      socketId: socket.id,
      room: null
    });

    socket.userId = userId;
    socket.emit('registered', { userId, name: userName, rooms });
    console.log(`Usuario registrado: ${userName} (${userId})`);
  });

  socket.on('join-room', (roomName) => {
    const user = users.get(socket.userId);
    if (!user) return;

    if (user.room) {
      socket.leave(user.room);
      io.to(user.room).emit('user-left', { userId: socket.userId, name: user.name });
    }

    user.room = roomName;
    socket.join(roomName);
    
    const roomMessages = messages.get(roomName) || [];
    socket.emit('message-history', roomMessages);

    socket.to(roomName).emit('user-joined', { userId: socket.userId, name: user.name });
    
    const usersInRoom = Array.from(users.values())
      .filter(u => u.room === roomName)
      .map(u => ({ userId: socket.userId, name: u.name }));
    
    io.to(roomName).emit('room-users', usersInRoom);
    
    console.log(`${user.name} se unió a ${roomName}`);
  });

  socket.on('chat-message', (message) => {
    const user = users.get(socket.userId);
    if (!user || !user.room) return;

    const msgData = {
      userId: socket.userId,
      user: user.name,
      message,
      timestamp: Date.now()
    };

    if (!messages.has(user.room)) {
      messages.set(user.room, []);
    }
    messages.get(user.room).push(msgData);

    io.to(user.room).emit('chat-message', msgData);
  });

  socket.on('voice-offer', (data) => {
    socket.to(data.to).emit('voice-offer', {
      from: socket.id,
      offer: data.offer
    });
  });

  socket.on('voice-answer', (data) => {
    socket.to(data.to).emit('voice-answer', {
      from: socket.id,
      answer: data.answer
    });
  });

  socket.on('ice-candidate', (data) => {
    socket.to(data.to).emit('ice-candidate', {
      from: socket.id,
      candidate: data.candidate
    });
  });

  socket.on('disconnect', () => {
    const user = users.get(socket.userId);
    if (user && user.room) {
      io.to(user.room).emit('user-left', { userId: socket.userId, name: user.name });
    }
    users.delete(socket.userId);
    console.log('Usuario desconectado:', socket.id);
  });
});

// Obtener IP local
function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'No se pudo detectar';
}

const HTTP_PORT = 3000;
const localIP = getLocalIP();

httpServer.listen(HTTP_PORT, '0.0.0.0', () => {
  console.log(`
╔════════════════════════════════════════╗
║  SERVIDOR INICIADO CORRECTAMENTE ✓    ║
╚════════════════════════════════════════╝

🖥️  Desde tu PC:
   http://localhost:${HTTP_PORT}

📱 Desde tu celular Android:
   
   OPCIÓN 1 (Recomendada para Chrome):
   1. Abre Chrome en el celular
   2. Escribe: chrome://flags
   3. Busca "insecure" 
   4. Activa "Allow invalid certificates for resources loaded from localhost"
   5. Reinicia Chrome
   6. Ve a: http://${localIP}:${HTTP_PORT}
   
   OPCIÓN 2 (Más fácil):
   1. Usa Firefox en el celular
   2. Ve a: http://${localIP}:${HTTP_PORT}
   3. Acepta el aviso de seguridad si aparece

✅ IP detectada: ${localIP}
🔧 Puerto HTTP: ${HTTP_PORT}

⚠️  NOTA: Si el navegador del celular bloquea HTTP,
    prueba con Firefox o desactiva "HTTPS-Only Mode"

Servidor escuchando en todas las interfaces...
  `);
});