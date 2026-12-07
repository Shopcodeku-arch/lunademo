import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { applyMotionPref } from './utils/motion';

applyMotionPref(); // preferensi "Animasi penuh" berlaku sebelum tampilan pertama digambar

createRoot(document.getElementById('root')!).render(<App />);
