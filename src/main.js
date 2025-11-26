import './style.css';
import { PacmanGame } from './game/PacmanGame.js';
import { db, auth } from './firebase.js';
import { doc, getDoc, setDoc, updateDoc, serverTimestamp, collection, query, orderBy, limit, getDocs } from 'firebase/firestore';
import { signInAnonymously } from 'firebase/auth';

class GameManager {
  constructor() {
    this.playerName = '';
    this.game = null;
    this.highScores = this.loadHighScores();
    this.playerDocId = '';
    
    this.initStartScreen();
  }

  initStartScreen() {
    const startBtn = document.getElementById('startBtn');
    const playerNameInput = document.getElementById('playerName');
    const exitBtn = document.getElementById('exitBtn');
    
    this.displayHighScores();
    
    startBtn.addEventListener('click', () => this.startGame());
    playerNameInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') this.startGame();
    });
    exitBtn.addEventListener('click', () => this.exitGame());
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.exitGame();
    });
  }

  async startGame() {
    const playerNameInput = document.getElementById('playerName');
    this.playerName = playerNameInput.value.trim() || 'Jugador';
    try {
      await signInAnonymously(auth);
    } catch (e) {
      const code = e && e.code ? String(e.code) : '';
      console.warn('Auth sign-in error:', code);
    }
    const nameId = this.playerName.toLowerCase();
    const userRef = doc(db, 'users', nameId);
    try {
      const existing = await getDoc(userRef);
      if (existing.exists()) {
        this.playerDocId = nameId;
      } else {
        await setDoc(userRef, { name: this.playerName, score: 0, createdAt: serverTimestamp() });
        this.playerDocId = nameId;
      }
    } catch (err) {
      alert('No se pudo guardar el usuario en la base de datos.');
      return;
    }
    
    document.getElementById('startScreen').classList.add('hidden');
    document.getElementById('gameScreen').classList.remove('hidden');
    document.getElementById('playerDisplay').textContent = this.playerName;
    
    const canvas = document.getElementById('scene');
    const scoreEl = document.getElementById('score');
    const livesEl = document.getElementById('lives');
    const levelEl = document.getElementById('level');
    const messageEl = document.getElementById('message');

    this.game = new PacmanGame({
      canvas,
      ui: { scoreEl, livesEl, levelEl, messageEl },
      onGameOver: (score) => this.handleGameOver(score),
    });

    this.game.start();
    window.addEventListener('resize', () => this.game.handleResize());
  }

  handleGameOver(finalScore) {
    this.saveHighScore(this.playerName, finalScore);
    this.displayHighScores();
    if (this.playerDocId) {
      updateDoc(doc(db, 'users', this.playerDocId), { score: finalScore, updatedAt: serverTimestamp() }).catch(() => {});
    }
    
    setTimeout(() => {
      document.getElementById('gameScreen').classList.add('hidden');
      document.getElementById('startScreen').classList.remove('hidden');
    }, 3000);
  }

  exitGame() {
    if (!this.game) return;
    const score = this.game.score || 0;
    this.game.endGame(`Juego guardado. Puntaje: ${score}`);
    this.handleGameOver(score);
  }

  loadHighScores() {
    const saved = localStorage.getItem('pacman3d-highscores');
    return saved ? JSON.parse(saved) : [];
  }

  saveHighScore(name, score) {
    this.highScores.push({ name, score, date: new Date().toLocaleDateString() });
    this.highScores.sort((a, b) => b.score - a.score);
    this.highScores = this.highScores.slice(0, 5);
    localStorage.setItem('pacman3d-highscores', JSON.stringify(this.highScores));
  }

  async displayHighScores() {
    const list = document.getElementById('highScoresList');
    try {
      const q = query(collection(db, 'users'), orderBy('score', 'desc'), limit(5));
      const snap = await getDocs(q);
      const scores = [];
      snap.forEach((d) => {
        const data = d.data();
        if (typeof data.score === 'number' && typeof data.name === 'string') scores.push({ name: data.name, score: data.score });
      });
      if (scores.length === 0) {
        list.innerHTML = '<div>No hay puntajes aún</div>';
        return;
      }
      list.innerHTML = scores.map((s, i) => `<div>${i + 1}. ${s.name} - ${s.score}</div>`).join('');
    } catch (_) {
      if (this.highScores.length === 0) {
        list.innerHTML = '<div>No hay puntajes aún</div>';
        return;
      }
      list.innerHTML = this.highScores.map((score, i) => `<div>${i + 1}. ${score.name} - ${score.score}</div>`).join('');
    }
  }
}

new GameManager();
