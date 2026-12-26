import { mount } from 'svelte'
import './phone.css'
import Phone from './Phone.svelte'
import { followKeyboard } from './viewport'

followKeyboard()

const target = document.getElementById('app')!
target.innerHTML = ''
export default mount(Phone, { target })
