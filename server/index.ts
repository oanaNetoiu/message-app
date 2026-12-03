import {createServer} from 'http';
import { Server } from 'socket.io';
import express from 'express';
import cors from 'cors';
import pool from './db';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';

const app= express();
app.use(cors({
    origin: "http://localhost:5173"
}));
app.use(express.json());
const server= createServer(app);
const io= new Server(server, 
{
    cors: 
    {
        origin: "http://localhost:5173", 
        methods: ["GET", "POST"]
    }
});

app.get('/api/rooms/:roomId/messages', async (req, res) => {
    try {
        const roomId= req.params.roomId;
        // TODO 1: Extrage `roomId` din adresa URL (req.params)
        // Hint: const roomId = ...

       const[mess]= await pool.query(
            'SELECT `content`, `user_email`, `timestamp` FROM `messages` WHERE `room_id`= ? ORDER BY `timestamp` ASC', [roomId]
        ) as any[];
        // TODO 2: Execută interogarea SQL pentru a extrage mesajele DOAR pentru acea cameră
        // Hint: 'SELECT `content`, `user_email`, `timestamp` FROM `messages` WHERE `room_id` = ? ORDER BY `timestamp` ASC'
        // Pasează roomId-ul pentru semnul întrebării!
        // Nu uita de backticks ( ` ) pentru `timestamp`, exact cum am făcut la repararea erorii de dinainte.

        res.status(200).json(mess);
        // TODO 3: Trimite rezultatul către frontend (status 200)

    } catch (error) {
        console.error("Eroare la preluarea mesajelor din cameră:", error);
        res.status(500).json({ error: "Eroare la încărcarea istoricului" });
    }
});

app.post('/api/rooms', async (req, res) => {
    try {
        const {name, admin_id}= (req.body);
        // TODO 1: Extrage `name` și `admin_id` din corpul cererii (req.body)
        // Hint: const { ... } = req.body;
        const[result]= await pool.query(
            'INSERT INTO rooms (name,admin_id) VALUES (?,?)', [name, admin_id]) as any[];
        // TODO 2: Execută interogarea SQL pentru a insera noua cameră în tabelul `rooms`
        // Hint: INSERT INTO rooms (name, admin_id) VALUES (?, ?)
        // Trebuie să salvezi rezultatul interogării pentru a putea lua ID-ul generat.
        // ex: const [result] = await pool.query( ... ) as any[];

        const newRoomId= result.insertId;
        // TODO 3: Extrage ID-ul noii camere (pe care MySQL l-a generat automat)
        // Hint: Pachetul mysql2 pune acest ID într-o proprietate numită `insertId` a rezultatului.
        // ex: const newRoomId = result.insertId;

        await pool.query(
            'INSERT INTO RoomMembers (room_id, user_id) VALUES(?,?)',[newRoomId, admin_id]) as any[];
        // TODO 4: Execută a doua interogare SQL pentru a adăuga adminul în tabelul `RoomMembers`
        // Hint: INSERT INTO RoomMembers (room_id, user_id) VALUES (?, ?)
        // Folosește newRoomId și admin_id pentru valorile cu semnul întrebării.

        res.status(201).json({message: "Grup creat cu succes!", roomId: newRoomId});
        // TODO 5: Trimite un răspuns de succes către frontend, eventual incluzând ID-ul noii camere
        // Hint: res.status(201).json({ message: "Grup creat cu succes!", roomId: newRoomId });

    } catch (error) {
        console.error("Eroare la crearea camerei:", error);
        res.status(500).json({ error: "Eroare internă la crearea grupului" });
    }
});

app.delete('/api/rooms/:roomId', async (req, res) => {
    try {
        const roomId = req.params.roomId;
        const { requesterId } = req.body;

        // 1. Verificăm din motive de securitate dacă cel care apasă e cu adevărat adminul
        const [room] = await pool.query('SELECT admin_id FROM rooms WHERE id = ?', [roomId]) as any[];
        
        if (room.length === 0 || room[0].admin_id !== requesterId) {
            return res.status(403).json({ error: "Doar adminul poate șterge grupul!" });
        }

        // 2. Ștergem absolut toate mesajele din acest grup
        await pool.query('DELETE FROM messages WHERE room_id = ?', [roomId]);
        
        // 3. Ștergem toți membrii grupului (inclusiv adminul) din legătură
        await pool.query('DELETE FROM RoomMembers WHERE room_id = ?', [roomId]);
        
        // 4. Abia acum baza de date ne lasă să ștergem grupul în sine
        await pool.query('DELETE FROM rooms WHERE id = ?', [roomId]);

        res.status(200).json({ message: "Grup șters cu succes!" });

    } catch (error) {
        console.error("Eroare la ștergerea grupului:", error);
        res.status(500).json({ error: "Eroare internă la ștergerea grupului" });
    }
});

app.put('/api/rooms/:roomId/read', async (req, res) => {
    try {
        const roomId = req.params.roomId;
        const { userId } = req.body;

        if (!userId) {
            return res.status(400).json({ error: "Lipseste ID-ul utilizatorului." });
        }

        // Actualizăm timpul la care acest utilizator a deschis ultima oară această cameră
        await pool.query(
            'UPDATE RoomMembers SET last_read_at = CURRENT_TIMESTAMP WHERE room_id = ? AND user_id = ?',
            [roomId, userId]
        );

        res.status(200).json({ message: "Statusul de citire a fost actualizat." });
    } catch (error) {
        console.error("Eroare la actualizarea citirii:", error);
        res.status(500).json({ error: "Eroare internă" });
    }
});

app.post('/api/rooms/private', async (req, res) => {
    try {
        const { user1Id, user2Id } = req.body;

        if (!user1Id || !user2Id) {
            return res.status(400).json({ error: "Avem nevoie de ambii utilizatori!" });
        }

        // 1. Verificăm dacă există deja o cameră PRIVATĂ comună între user1 și user2
        const [existingRooms] = await pool.query(`
            SELECT r.id 
            FROM rooms r
            JOIN RoomMembers rm1 ON r.id = rm1.room_id
            JOIN RoomMembers rm2 ON r.id = rm2.room_id
            WHERE r.is_private = TRUE 
              AND rm1.user_id = ? 
              AND rm2.user_id = ?
        `, [user1Id, user2Id]) as any[];

        if (existingRooms.length > 0) {
            // Dacă există deja, returnăm direct ID-ul acelei camere pentru a încărca istoricul
            return res.status(200).json({ roomId: existingRooms[0].id, message: "Camera există deja." });
        }

        // 2. Dacă NU există, creăm o cameră privată nouă
        // La camerele private, numele nu contează așa mult pentru că în frontend vom afișa numele celuilalt user
        const [result] = await pool.query(
            'INSERT INTO rooms (name, admin_id, is_private) VALUES (?, ?, ?)', 
            ['Private Chat', user1Id, true]
        ) as any[];

        const newRoomId = result.insertId;

        // 3. Îi adăugăm pe AMÂNDOI în această cameră instantaneu
        await pool.query(
            'INSERT INTO RoomMembers (room_id, user_id) VALUES (?, ?), (?, ?)',
            [newRoomId, user1Id, newRoomId, user2Id]
        );

        res.status(201).json({ roomId: newRoomId, message: "Chat privat creat cu succes!" });

    } catch (error) {
        console.error("Eroare la crearea chat-ului privat:", error);
        res.status(500).json({ error: "Eroare internă" });
    }
});

app.get('/api/users/:userId/rooms', async (req, res) => {
    try {
        const userId = req.params.userId;

        // Am adăugat "EXISTS (...)" pentru a verifica dacă există vreun mesaj mai nou decât last_read_at
        const [rooms] = await pool.query(`
            SELECT 
                r.id, 
                r.admin_id, 
                r.is_private,
                CASE 
                    WHEN r.is_private = TRUE THEN (
                        SELECT u.email 
                        FROM Users u 
                        JOIN RoomMembers rm2 ON u.id = rm2.user_id 
                        WHERE rm2.room_id = r.id AND rm2.user_id != ? 
                        LIMIT 1
                    )
                    ELSE r.name 
                END AS name,
                EXISTS (
                    SELECT 1 
                    FROM messages m 
                    WHERE m.room_id = r.id AND m.timestamp > rm.last_read_at
                ) AS hasUnread
            FROM rooms r
            JOIN RoomMembers rm ON r.id = rm.room_id
            WHERE rm.user_id = ?
        `, [userId, userId]) as any[];

        // MySQL returnează 1 sau 0 pentru EXISTS. Îl transformăm în "true" sau "false" pentru React.
        const formattedRooms = rooms.map((room: any) => ({
            ...room,
            hasUnread: room.hasUnread === 1
        }));

        res.status(200).json(formattedRooms);

    } catch (error) {
        console.error("Eroare la preluarea camerelor:", error);
        res.status(500).json({ error: "Eroare internă la încărcarea camerelor" });
    }
});

app.post('/api/rooms/:roomId/members', async (req, res) => {
    try {
        const roomId= req.params.roomId;
        // TODO 1: Extrage `roomId` din adresa URL (req.params)
        
        const {userIdToAdd, requesterId}= req.body;
        // TODO 2: Extrage `userIdToAdd` (pe cine adăugăm) și `requesterId` (cine face cererea) din corpul cererii (req.body)
        // Hint: const { userIdToAdd, requesterId } = req.body;
        const[room]= await pool.query(
        'SELECT admin_id FROM rooms WHERE id= ?',[roomId]
        ) as any[]; 
        
        if(room[0].admin_id!= requesterId || room.length==0)
            return res.status(403).json({error: "Doar adminii pot adauga membri!"});
        
        // TODO 3: Verifică dacă requester-ul este cu adevărat adminul camerei
        // Hint: Fă un SELECT admin_id FROM rooms WHERE id = ? (folosind roomId)
        // const [room] = await pool.query(...) as any[];
        
        // Dacă camera nu există sau room[0].admin_id este diferit de requesterId, 
        // dă-i return res.status(403).json({ error: "Nu ai permisiunea să adaugi membri!" });

        await pool.query(
            'INSERT INTO RoomMembers (room_id, user_id) VALUES (?,?)',[roomId, userIdToAdd]
        );
        // TODO 4: Dacă am trecut de verificare, inserează noul membru în RoomMembers
        // Hint: INSERT INTO RoomMembers (room_id, user_id) VALUES (?, ?) 
        // Pasează roomId și userIdToAdd

        res.status(200).json({message: "Utilizator adaugat cu succes."});
        // TODO 5: Trimite un răspuns de succes
        // Hint: res.status(200).json({ message: "Utilizator adăugat cu succes!" });

    } catch (error) {
        console.error("Eroare la adăugarea membrului:", error);
        res.status(500).json({ error: "Eroare internă" });
    }
});

app.get('/api/rooms/:roomId/members', async (req, res) => {
    try {
        const roomId = req.params.roomId;
        const [members] = await pool.query(
            'SELECT user_id FROM RoomMembers WHERE room_id = ?', 
            [roomId]
        ) as any[];
        
        // Extragem doar numerele (ID-urile) într-o listă simplă, ex: [1, 3, 5]
        const memberIds = members.map((m: any) => m.user_id);
        res.status(200).json(memberIds);

    } catch (error) {
        console.error("Eroare la preluarea membrilor:", error);
        res.status(500).json({ error: "Eroare internă la preluarea membrilor" });
    }
});

io.on('connection', (socket) => {
    console.log('Un utilizator s-a conectat:', socket.id);

    socket.on('joinRoom', (roomId) => {socket.join(roomId.toString())});
    // TODO 1: Creează un ascultător pentru evenimentul 'joinRoom'
    // Când frontend-ul ne spune că a intrat într-o cameră, îl adăugăm în acel "canal" Socket.io.
    // Hint: socket.on('joinRoom', (roomId) => { ... })
    // În interior, folosește funcția nativă: socket.join(roomId.toString());

socket.on('sendMessage', async (data) => {
    await pool.query(
        'INSERT INTO messages (content, user_email, room_id) VALUES (?,?,?)', [data.content, data.user_email, data.roomId]);
    io.to(data.roomId.toString()).emit('receiveMessage', data);
});
    // TODO 2: Modifică ascultătorul tău vechi pentru 'sendMessage' (sau cum l-ai numit)
    // Acum, datele pe care le primești (data) vor conține: content, user_email și roomId.
    // Hint: socket.on('sendMessage', async (data) => { ... })


        // TODO 3: (În interiorul la sendMessage) Salvează mesajul în baza de date cu tot cu room_id
        // Hint: await pool.query('INSERT INTO messages (content, user_email, room_id) VALUES (?, ?, ?)', [data.content, data.user_email, data.roomId]);


        // TODO 4: (În interiorul la sendMessage) Trimite mesajul DOAR celor din acea cameră!
        // În loc de io.emit(...), vom folosi io.to(...)
        // Hint: io.to(data.roomId.toString()).emit('receiveMessage', data);

    
    socket.on('disconnect', () => {
        console.log('Utilizator deconectat:', socket.id);
    });
});

const PORT= 3000;
app.use(cors());
app.use(express.json());

app.post('/api/register', async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) 
        {
            return res.status(400).json({ error: "Email si parola obligatorii." });
        }

       const [rows]= await pool.query('SELECT * FROM Users WHERE email= ?', [email]) as any[];
        if( rows.length > 0)
        {
            return res.status(400).json({error:"Email deja folosit"});
        }
        const hashedPassword= await bcrypt.hash(password, 10);
        await pool.query(
            'INSERT INTO Users(email, password_hash) VALUES (?, ?)', 
            [email, hashedPassword]
        );
        res.status(201).json({ message: "Utilizator creat cu succes!" });

    } catch (error) {
        console.error('Eroare la înregistrare:', error);
        res.status(500).json({ error: "Eroare internă a serverului" });
    }
});

app.post('/api/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ error: "Email si parola obligatorii." });
        }
        const [rows]= await pool.query('SELECT * FROM Users WHERE email= ?', [email]) as any[];
        if(rows.length==0)
        {
            return res.status(401).json({error:"Email sau parola incorecta"});
        }
        const user= rows[0];
        const isPasswordValid= await bcrypt.compare(password, user.password_hash);
        if (!isPasswordValid)
          {
            return res.status(401).json({error:"Email sau parola incorecta"});
          }
        //token jwt
        const token = jwt.sign(
            { id: user.id, email: user.email }, // info stocate in token
            'super_secret_key', // cheia secreta (hasura)
            { expiresIn: '24h' } // expira intr o zi tokenul
        );

         res.status(200).json({ message: "Login reusit!", token });

    } catch (error) {
        console.error('Eroare la login:', error);
        res.status(500).json({ error: "Eroare internă a serverului" });
    }
});

app.get('/api/users', async (req, res) => {
    try {
        const [users] = await pool.query('SELECT id, email FROM Users') as any[];
        res.status(200).json(users);
    } catch (error) {
        console.error('Eroare la preluarea utilizatorilor:', error);
        res.status(500).json({ error: "Eroare internă a serverului" });
    }
});

server.listen(PORT, async () => {
    console.log(`Serverul a pornit și ascultă pe http://localhost:${PORT}`);
    
    try {
        await pool.query('SELECT 1');
        
        console.log('conexiunea la baza de date a reusit!');
    } catch (error) {
        console.error('eroare la conectarea cu baza de date:', error);
    }
});