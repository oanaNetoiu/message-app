import { useEffect, useState, useRef } from 'react';
import { io } from 'socket.io-client';

const socket = io('http://localhost:3000');

function Chat() {
  // ==========================================
  // 1. ZONA DE STATE-URI
  // ==========================================
  const [userId, setUserId] = useState<number | null>(null);
  const [userEmail, setUserEmail] = useState<string>(''); 
  const [usersList, setUsersList] = useState<any[]>([]);
  
  const [rooms, setRooms] = useState<any[]>([]);
  const [selectedRoom, setSelectedRoom] = useState<any | null>(null);
  const [newRoomName, setNewRoomName] = useState("");
  
  const [messages, setMessages] = useState<any[]>([]);
  const [currentMessage, setCurrentMessage] = useState('');
  
  const [selectedUsersToAdd, setSelectedUsersToAdd] = useState<number[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [existingMembers, setExistingMembers] = useState<number[]>([]);

  // Refs pentru ca Socket.io să știe mereu unde ne aflăm fără să rateze mesaje
  const userIdRef = useRef<number | null>(null);
  const selectedRoomRef = useRef<any | null>(null);

  useEffect(() => { userIdRef.current = userId; }, [userId]);
  useEffect(() => { selectedRoomRef.current = selectedRoom; }, [selectedRoom]);

  // ==========================================
  // 2. EXTRAGEREA DATELOR LA PORNIRE
  // ==========================================
  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token) {
      try {
        const payload = JSON.parse(atob(token.split('.')[1]));
        setUserId(payload.id);
        setUserEmail(payload.email);
        loadRooms(payload.id); 
      } catch (e) { 
        console.error("Eroare la decodarea token-ului", e); 
      }
    }

    const fetchUsers = async () => {
      try {
        const res = await fetch('http://localhost:3000/api/users');
        setUsersList(await res.json());
      } catch (err) { console.error("Eroare utilizatori:", err); }
    };
    fetchUsers();

    // ASCULTĂM MESAJE NOI DE LA SERVER
    socket.on('receiveMessage', (data) => {
      // Dacă primim un mesaj pentru camera în care SUNTEM ACUM
      if (selectedRoomRef.current && selectedRoomRef.current.id === data.roomId) {
        const now = new Date();
        const formattedMsg = {
          text: data.content,
          sender: data.user_email,
          time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          date: now.toLocaleDateString()
        };
        setMessages((prev) => [...prev, formattedMsg]);
        
        // Trimitem la server confirmarea că am citit mesajul (pentru a nu rămâne unread)
        if (userIdRef.current) {
          fetch(`http://localhost:3000/api/rooms/${data.roomId}/read`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: userIdRef.current })
          }).catch(console.error);
        }
      } else {
        // Dacă suntem în ALTFEL de ecran/grup, adăugăm iconița portocalie la grup
        setRooms(prevRooms => prevRooms.map(r => 
          r.id === data.roomId ? { ...r, hasUnread: true } : r
        ));
      }
    });

    return () => { socket.off('receiveMessage'); };
  }, []);

  // ==========================================
  // 3. FUNCȚIILE APLICAȚIEI
  // ==========================================
  const loadRooms = async (id: number) => {
    try {
      const response = await fetch(`http://localhost:3000/api/users/${id}/rooms`);
      if (response.ok) {
        const data = await response.json();
        setRooms(data);
      }
    } catch (error) {
      console.error("Eroare la aducerea camerelor:", error);
    }
  };

  const handleCreateRoom = async () => {
    if (!newRoomName || !userId) return;
    try {
      const response = await fetch('http://localhost:3000/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newRoomName, admin_id: userId })
      });
      if (response.ok) {
        setNewRoomName(""); 
        loadRooms(userId);
      }
    } catch (error) { console.error("Eroare:", error); }
  };

  const handleStartPrivateChat = async (targetUserId: number) => {
    if (!userId) return;
    try {
      const response = await fetch('http://localhost:3000/api/rooms/private', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user1Id: userId, user2Id: targetUserId })
      });
      if (response.ok) loadRooms(userId);
    } catch (error) { console.error("Eroare:", error); }
  };

  const handleSelectRoom = async (room: any) => {
    setSelectedRoom(room); 
    socket.emit('joinRoom', room.id); 

    // Ștergem notificarea vizuală de "necitit"
    setRooms(prevRooms => prevRooms.map(r => 
      r.id === room.id ? { ...r, hasUnread: false } : r
    ));

    // Spunem bazei de date că am citit mesajele acum
    if (userId) {
      fetch(`http://localhost:3000/api/rooms/${room.id}/read`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId })
      }).catch(console.error);
    }

    try {
      const response = await fetch(`http://localhost:3000/api/rooms/${room.id}/messages`);
      if (response.ok) {
        const data = await response.json();
        const formatted = data.map((m: any) => ({
          text: m.content,
          sender: m.user_email,
          time: new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          date: new Date(m.timestamp).toLocaleDateString()
        }));
        setMessages(formatted); 
      }
    } catch (error) { console.error("Eroare:", error); }
  };

  const handleDeleteRoom = async () => {
    const isConfirmed = window.confirm("Ești sigur că dorești să ștergi grupul? Această acțiune este ireversibilă.");
    if (!isConfirmed || !selectedRoom || !userId) return;

    try {
      const response = await fetch(`http://localhost:3000/api/rooms/${selectedRoom.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requesterId: userId })
      });

      if (response.ok) {
        setSelectedRoom(null);
        loadRooms(userId);
      } else {
        const data = await response.json();
        alert(data.error);
      }
    } catch (error) { console.error("Eroare:", error); }
  };

  const handleOpenAddMembersModal = async () => {
    if (!selectedRoom) return;
    try {
      const response = await fetch(`http://localhost:3000/api/rooms/${selectedRoom.id}/members`);
      if (response.ok) {
        const data = await response.json();
        setExistingMembers(data);
        setIsModalOpen(true);
      }
    } catch (error) { console.error("Eroare:", error); }
  };

  const handleAddMembers = async () => {
    if (selectedUsersToAdd.length === 0) return;
    try {
      const requests = selectedUsersToAdd.map(id => 
        fetch(`http://localhost:3000/api/rooms/${selectedRoom.id}/members`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userIdToAdd: id, requesterId: userId })
        })
      );
      await Promise.all(requests);
      setSelectedUsersToAdd([]); 
      setIsModalOpen(false); 
    } catch (error) { console.error("Eroare:", error); }
  };

  const sendMessage = () => {
    if (currentMessage.trim() !== '' && selectedRoom) {
      socket.emit('sendMessage', {
        content: currentMessage,  
        user_email: userEmail,    
        roomId: selectedRoom.id   
      });
      setCurrentMessage(''); 
    }
  };

  // ==========================================
  // 4. INTERFAȚA VIZUALĂ (HTML)
  // ==========================================
  return (
    <div style={{color:'black', display: 'flex', gap: '20px', maxWidth: '800px', margin: '0 auto', height: '90vh', position: 'relative' }}>
      
      {/* PANOU STÂNGA */}
      <div style={{ width: '250px', padding: '15px', backgroundColor: '#f1f1f1', borderRadius: '10px' }}>
        <h3>Profilul meu✨</h3>
        <div style={{ background: '#d1e7dd', padding: '10px', borderRadius: '5px', marginBottom: '20px' }}>
          <strong>Eu:</strong> {userEmail}
        </div>
        <h3>Ceilalți utilizatori✨</h3>
        <ul style={{ listStyleType: 'none', padding: 0 }}>
          {usersList.filter(u => u.email !== userEmail).map((user) => (
            <li key={user.id} style={{ padding: '8px', borderBottom: '1px solid #ccc', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{user.email}</span>
              <button onClick={() => handleStartPrivateChat(user.id)} style={{ cursor: 'pointer', background: 'none', border: 'none', fontSize: '18px' }}>
                💬
              </button>
            </li>
          ))}
        </ul>
      </div>

      {/* PANOU DREAPTA */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        
        {!selectedRoom ? (
          <div style={{ padding: '20px', border: '2px solid #ccc', borderRadius: '10px', backgroundColor: '#e5ddd5', flex: 1 }}>
           <h2 style={{ color: '#000000', marginTop: 0 }}>Grupuri și Conversații📩</h2>
            
            <div style={{ marginBottom: '20px', display: 'flex', gap: '10px' }}>
              <input 
                type="text" placeholder="Nume grup nou..." value={newRoomName} 
                onChange={(e) => setNewRoomName(e.target.value)} style={{ padding: '10px', flex: 1 }}
              />
              <button onClick={handleCreateRoom} style={{ padding: '10px' }}>Creează Grup</button>
            </div>

            <ul style={{ listStyleType: 'none', padding: 0 }}>
              {rooms.length === 0 ? <p>Nicio conversație momentan.</p> : null}
              {rooms.map((room) => (
                <li 
                  key={room.id} 
                  onClick={() => handleSelectRoom(room)}
                  style={{ cursor: 'pointer', padding: '15px', borderBottom: '1px solid #ccc', backgroundColor: '#fff', marginBottom: '10px', borderRadius: '5px', display: 'flex', alignItems: 'center', gap: '10px' }}
                >
                  {room.is_private ? '👤' : '👥'} <strong>{room.name}</strong>
                  
                  {/* ICONIȚA PENTRU MESAJE NECITITE */}
                  {room.hasUnread && (
                    <span style={{ 
                      marginLeft: 'auto', 
                      backgroundColor: '#ff6600', 
                      color: 'white', 
                      borderRadius: '50%', 
                      width: '20px', 
                      height: '20px', 
                      display: 'flex', 
                      alignItems: 'center', 
                      justifyContent: 'center', 
                      fontSize: '12px',
                      fontWeight: 'bold',
                      boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
                    }}>
                      !
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
            
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                <button onClick={() => setSelectedRoom(null)} style={{ padding: '5px 10px' }}>⬅ Înapoi</button>
                <h2>{selectedRoom.is_private ? '' : 'Grup: '} {selectedRoom.name}</h2>
              </div>

              {selectedRoom.admin_id === userId && !selectedRoom.is_private && (
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button onClick={handleOpenAddMembersModal} style={{ padding: '8px 15px', backgroundColor: '#4CAF50', color: 'white', border: 'none', borderRadius: '5px', cursor: 'pointer' }}>
                    👥 Adaugă Membri
                  </button>
                  <button onClick={handleDeleteRoom} style={{ padding: '8px 15px', backgroundColor: '#f44336', color: 'white', border: 'none', borderRadius: '5px', cursor: 'pointer' }}>
                    🗑️ Șterge Grup
                  </button>
                </div>
              )}
            </div>

            <div style={{ flex: 1, border: '2px solid #ccc', borderRadius: '10px', padding: '15px', overflowY: 'scroll', backgroundColor: '#e5ddd5' }}>
              {messages.map((msg, index) => {
                const isMe = msg.sender === userEmail;
                return (
                  <div key={index} style={{ display: 'flex', flexDirection: 'column', alignItems: isMe ? 'flex-end' : 'flex-start', margin: '10px 0' }}>
                    {!isMe && <div style={{ fontSize: '11px', color: '#000000', marginBottom: '2px' }}>{msg.sender}</div>}
                    <div style={{ backgroundColor: isMe ? '#dcf8c6' : '#ffffff', padding: '8px 12px', borderRadius: '10px', maxWidth: '70%' }}>
                      <div>{msg.text}</div>
                      <div style={{ fontSize: '10px', color: '#000000', marginTop: '5px', textAlign: 'right' }}>
                        {msg.time} | {msg.date}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
              <input type="text" value={currentMessage} onChange={(e) => setCurrentMessage(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && sendMessage()} style={{ flex: 1, padding: '10px' }} />
              <button onClick={sendMessage} style={{ padding: '10px 20px' }}>Trimite</button>
            </div>
          </div>
        )}

      </div>

      {isModalOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', backgroundColor: 'rgba(0,0,0,0.6)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 1000 }}>
          <div style={{ backgroundColor: 'white', padding: '25px', borderRadius: '10px', width: '400px', maxWidth: '90%' }}>
            <h3 style={{ marginTop: 0, marginBottom: '15px' }}>Selectează utilizatori</h3>
            <div style={{ maxHeight: '250px', overflowY: 'auto', border: '1px solid #ccc', padding: '10px', marginBottom: '20px', borderRadius: '5px' }}>
              {usersList.filter(u => u.id !== userId).map((user) => {
                const isAlreadyInGroup = existingMembers.includes(user.id);
                return (
                  <label key={user.id} style={{ display: 'flex', alignItems: 'center', marginBottom: '10px', cursor: isAlreadyInGroup ? 'not-allowed' : 'pointer', opacity: isAlreadyInGroup ? 0.5 : 1 }}>
                    <input type="checkbox" value={user.id} checked={isAlreadyInGroup || selectedUsersToAdd.includes(user.id)} disabled={isAlreadyInGroup} onChange={(e) => { if (e.target.checked) setSelectedUsersToAdd(prev => [...prev, user.id]); else setSelectedUsersToAdd(prev => prev.filter(id => id !== user.id)); }} style={{ marginRight: '10px' }} />
                    {user.email} {isAlreadyInGroup && <span style={{fontSize: '12px', marginLeft: '5px'}}>(deja adăugat)</span>}
                  </label>
                );
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button onClick={() => { setIsModalOpen(false); setSelectedUsersToAdd([]); }} style={{ padding: '8px 15px', backgroundColor: '#ccc', border: 'none', borderRadius: '5px', cursor: 'pointer' }}>Anulează</button>
              <button onClick={handleAddMembers} style={{ padding: '8px 15px', backgroundColor: '#4CAF50', color: 'white', border: 'none', borderRadius: '5px', cursor: 'pointer' }}>Confirmă</button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

export default Chat;