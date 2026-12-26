/** Где остановились в выборе стиха: переживает переход на другую вкладку */
export const bible = $state<{
  testament: 'old' | 'new'
  book: string | null
  chapter: number | null
}>({ testament: 'new', book: null, chapter: null })
