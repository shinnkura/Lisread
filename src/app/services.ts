import { db } from '../services/storage/db';
import { BookRepository } from '../services/storage/BookRepository';
import { VocabularyRepository } from '../services/storage/VocabularyRepository';
import { EpubParser } from '../services/epub/EpubParser';
import { EjDictionary } from '../services/dictionary/EjDictionary';
import { FreeDictionary } from '../services/dictionary/FreeDictionary';
import { Wiktionary } from '../services/dictionary/Wiktionary';
import { WebSpeechService } from '../services/speech/SpeechService';
import { KokoroSpeechService } from '../services/speech/kokoro/KokoroSpeechService';
import { HybridSpeechService } from '../services/speech/HybridSpeechService';
import { NasLibrary } from '../services/nas/NasLibrary';

export const services = {
  books: new BookRepository(db),
  vocabulary: new VocabularyRepository(db),
  epub: new EpubParser(),
  jaDict: new EjDictionary(),
  enDict: new FreeDictionary(),
  phraseDict: new Wiktionary(),
  speech: new HybridSpeechService(new WebSpeechService(), new KokoroSpeechService()),
  nas: new NasLibrary(),
};
