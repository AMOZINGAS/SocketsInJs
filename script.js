// script.js — cliente WebSocket
const WS_URL = 'ws://localhost:3000';
let ws = null;
let myName = null;


const loginSection = document.getElementById('loginSection');
const chatSection = document.getElementById('chatSection');
const nameInput = document.getElementById('nameInput');
const joinBtn = document.getElementById('joinBtn');
const messagesDiv = document.getElementById('messages');
const sendForm = document.getElementById('sendForm');
const textInput = document.getElementById('textInput');
const statusDiv = document.getElementById('status');
const userCountDiv = document.getElementById('userCount');
const connectedList = document.getElementById('connectedList');


// Load last 5 messages from localStorage
function loadHistory(){

    const raw = localStorage.getItem('emoji_history');
    if(!raw) return;
    try{
        const arr = JSON.parse(raw);
        arr.forEach(m => renderMessage(m, false));
    }catch(e){
        console.warn('history parse', e)
    }

}


function saveToHistory(msg){

    try{
        const raw = localStorage.getItem('emoji_history');
        const arr = raw?JSON.parse(raw):[];
        arr.push(msg);
        while(arr.length>5) arr.shift();
        localStorage.setItem('emoji_history', JSON.stringify(arr));
    }catch(e){
        console.warn(e)
    }

}


function connect(){

    ws = new WebSocket(WS_URL);


    ws.addEventListener('open', () =>{
        
        statusDiv.textContent = 'Conectado';
        joinBtn.disabled = false;
        // announce
        ws.send(JSON.stringify({
            type:'join', 
            name: myName
        }));

    });


    ws.addEventListener('message', ev=>{

        const data = JSON.parse(ev.data);
        switch(data.type){
            case 'users':
                userCountDiv.textContent = `Usuarios: ${data.count}`;
                connectedList.innerHTML = `<small>${data.list.join(', ')}</small>`;
                break;
            case 'message':
                renderMessage(data.payload, data.payload.name===myName);
                saveToHistory(data.payload);
                break;
            case 'server_down':
                showServerDown();
                break;
        }

    });


    ws.addEventListener('close', ()=>{

        statusDiv.textContent = 'Desconectado';
        // mostrar mensaje amable
        showToast('El servidor se fue a tomar un café ☕. Intenta reconectarte más tarde.');
        // intentar reconectar en 3s
        setTimeout(()=>{
            // keep UI but try to reconnect
            try{
                connect()
            }
            catch(e){
                
            }
        },3000);

    });


    ws.addEventListener('error', ()=>{

        statusDiv.textContent = 'Error de conexión';

    });
}