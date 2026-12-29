import './theme.css';
import { useRoute } from './router';
import { LibraryView } from '../views/library/LibraryView';
import { ReaderView } from '../views/reader/ReaderView';
import { TtsLabView } from '../views/lab/TtsLabView';
import { NasView } from '../views/nas/NasView';

export default function App() {
  const route = useRoute();
  if (route.name === 'ttsLab') return <TtsLabView />;
  if (route.name === 'nas') return <NasView />;
  if (route.name === 'reader') return <ReaderView key={route.bookId} bookId={route.bookId} />;
  return <LibraryView />;
}
