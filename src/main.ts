import { mount } from 'svelte'
import './ui/fonts.css'
import './ui/theme.css'
import './ui/prefs.svelte'
import App from './App.svelte'

mount(App, { target: document.getElementById('app')! })
